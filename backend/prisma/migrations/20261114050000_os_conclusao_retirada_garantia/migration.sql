BEGIN;

ALTER TABLE public.ordens_servico
  ADD COLUMN conclusao_chave UUID,
  ADD COLUMN conclusao_numero_versao INTEGER,
  ADD COLUMN conclusao_em TIMESTAMPTZ(3),
  ADD COLUMN conclusao_por UUID,
  ADD COLUMN resultado_tecnico TEXT,
  ADD COLUMN condicao_final TEXT,
  ADD COLUMN garantia_proposta_id UUID,
  ADD COLUMN garantia_termos TEXT,
  ADD COLUMN retirada_chave UUID,
  ADD COLUMN retirada_em TIMESTAMPTZ(3),
  ADD COLUMN retirada_por UUID,
  ADD COLUMN recebedor_identificacao TEXT,
  ADD CONSTRAINT os_conclusao_campos_check CHECK (
    (conclusao_chave IS NULL AND conclusao_numero_versao IS NULL AND
      conclusao_em IS NULL AND conclusao_por IS NULL AND resultado_tecnico IS NULL AND
      condicao_final IS NULL AND garantia_proposta_id IS NULL AND garantia_termos IS NULL)
    OR (conclusao_chave IS NOT NULL AND conclusao_numero_versao > 0 AND
      conclusao_em IS NOT NULL AND conclusao_por IS NOT NULL AND
      resultado_tecnico IS NOT NULL AND char_length(resultado_tecnico) BETWEEN 1 AND 2000 AND
      btrim(resultado_tecnico) <> '' AND
      condicao_final IS NOT NULL AND char_length(condicao_final) BETWEEN 1 AND 2000 AND
      btrim(condicao_final) <> '' AND
      garantia_proposta_id IS NOT NULL AND
      (garantia_termos IS NULL OR btrim(garantia_termos) <> ''))
  ),
  ADD CONSTRAINT os_retirada_campos_check CHECK (
    (retirada_chave IS NULL AND retirada_em IS NULL AND retirada_por IS NULL AND
      recebedor_identificacao IS NULL)
    OR (retirada_chave IS NOT NULL AND retirada_em IS NOT NULL AND retirada_por IS NOT NULL AND
      recebedor_identificacao IS NOT NULL AND
      char_length(recebedor_identificacao) BETWEEN 1 AND 200 AND
      btrim(recebedor_identificacao) <> '')
  ),
  ADD CONSTRAINT os_conclusao_proposta_fkey FOREIGN KEY
    (garantia_proposta_id, empresa_id, filial_id, id, conclusao_numero_versao)
    REFERENCES public.ordens_servico_propostas
      (id, empresa_id, filial_id, os_id, numero_versao)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT os_conclusao_por_fkey FOREIGN KEY (conclusao_por)
    REFERENCES public.usuarios(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT os_retirada_por_fkey FOREIGN KEY (retirada_por)
    REFERENCES public.usuarios(id) ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX os_conclusao_chave_unica_idx ON public.ordens_servico
  (empresa_id, conclusao_chave);
CREATE UNIQUE INDEX os_retirada_chave_unica_idx ON public.ordens_servico
  (empresa_id, retirada_chave);
-- O índice parcial da entrega única é intencionalmente exclusivo do SQL:
-- Prisma não modela índices com predicado WHERE.
CREATE UNIQUE INDEX os_custodia_entrega_unica_idx
  ON public.ordens_servico_custodia_eventos(os_id) WHERE tipo = 'ENTREGA_CLIENTE';

-- Mesma reserva global usada pelas inserções de recepção, proposta e peças.
CREATE FUNCTION public.korus_os_reservar_chaves_encerramento() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE chave UUID;
BEGIN
  IF OLD.conclusao_chave IS NULL AND NEW.conclusao_chave IS NOT NULL THEN
    chave := NEW.conclusao_chave;
  ELSIF OLD.retirada_chave IS NULL AND NEW.retirada_chave IS NOT NULL THEN
    chave := NEW.retirada_chave;
  ELSE
    RETURN NEW;
  END IF;
  INSERT INTO public.chaves_os(empresa_id, chave) VALUES (NEW.empresa_id, chave)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'duplicate key value violates unique constraint'
      USING ERRCODE = '23505', CONSTRAINT = 'chaves_os_pkey';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_reservar_chaves_encerramento() FROM PUBLIC, korus_runtime;
CREATE TRIGGER os_reservar_chaves_encerramento BEFORE UPDATE ON public.ordens_servico
  FOR EACH ROW EXECUTE FUNCTION public.korus_os_reservar_chaves_encerramento();

GRANT UPDATE (motivo_encerramento, conclusao_chave, conclusao_numero_versao, conclusao_em,
  conclusao_por, resultado_tecnico, condicao_final, garantia_proposta_id,
  garantia_termos, retirada_chave, retirada_em, retirada_por,
  recebedor_identificacao) ON public.ordens_servico TO korus_runtime;

CREATE POLICY ordens_servico_update_retirada_operacional
ON public.ordens_servico FOR UPDATE TO korus_runtime
USING (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND situacao IN ('PRONTA_PARA_RETIRADA', 'RECUSADA_AGUARDANDO_RETIRADA')
  AND current_setting('app.current_perfil', true) = 'OPERACIONAL'
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido()
)
WITH CHECK (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND situacao = 'ENCERRADA'
  AND current_setting('app.current_perfil', true) = 'OPERACIONAL'
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido()
);

CREATE FUNCTION public.korus_os_validar_conclusao_retirada() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE proposta public.ordens_servico_propostas%ROWTYPE;
  xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
  usuario UUID := NULLIF(current_setting('app.current_usuario_id', true), '')::UUID;
BEGIN
  IF session_user <> 'korus_runtime' THEN RETURN NEW; END IF;
  IF OLD.conclusao_chave IS NULL THEN
    IF NEW.conclusao_chave IS NOT NULL THEN
      SELECT * INTO proposta FROM public.ordens_servico_propostas
        WHERE os_id = OLD.id ORDER BY numero_versao DESC LIMIT 1;
      IF OLD.situacao <> 'EM_EXECUCAO' OR NEW.situacao <> 'PRONTA_PARA_RETIRADA'
         OR NEW.conclusao_por IS DISTINCT FROM usuario
         OR NOT (current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
           OR (current_setting('app.current_perfil', true) = 'OPERACIONAL'
             AND OLD.tecnico_usuario_id = usuario))
         OR NOT public.korus_authorization_contexto_atual_valido()
         OR proposta.id IS NULL OR proposta.situacao <> 'AUTORIZADA'
         OR NEW.garantia_proposta_id IS DISTINCT FROM proposta.id
         OR NEW.conclusao_numero_versao IS DISTINCT FROM proposta.numero_versao
         OR NEW.garantia_termos IS DISTINCT FROM proposta.condicoes_garantia
         OR EXISTS (SELECT 1 FROM public.ordens_servico_custodia_terceiros e
           WHERE e.os_id = OLD.id GROUP BY e.os_id
           HAVING count(*) FILTER (WHERE e.tipo = 'SAIDA_TERCEIRO') <>
             count(*) FILTER (WHERE e.tipo = 'RETORNO_FILIAL')) THEN
        RAISE EXCEPTION 'conclusão exige execução, autorização e custódia na filial'
          USING ERRCODE = '23514';
      END IF;
    ELSIF ROW(NEW.conclusao_numero_versao,NEW.conclusao_em,NEW.conclusao_por,
      NEW.resultado_tecnico,NEW.condicao_final,NEW.garantia_proposta_id,
      NEW.garantia_termos) IS DISTINCT FROM
      ROW(OLD.conclusao_numero_versao,OLD.conclusao_em,OLD.conclusao_por,
      OLD.resultado_tecnico,OLD.condicao_final,OLD.garantia_proposta_id,
      OLD.garantia_termos) THEN
      RAISE EXCEPTION 'conclusão exige comando próprio' USING ERRCODE = '23514';
    END IF;
  ELSIF ROW(NEW.conclusao_chave,NEW.conclusao_numero_versao,NEW.conclusao_em,
    NEW.conclusao_por,NEW.resultado_tecnico,NEW.condicao_final,
    NEW.garantia_proposta_id,NEW.garantia_termos) IS DISTINCT FROM
    ROW(OLD.conclusao_chave,OLD.conclusao_numero_versao,OLD.conclusao_em,
    OLD.conclusao_por,OLD.resultado_tecnico,OLD.condicao_final,
    OLD.garantia_proposta_id,OLD.garantia_termos) THEN
    RAISE EXCEPTION 'conclusão imutável' USING ERRCODE = '23514';
  END IF;

  IF OLD.retirada_chave IS NULL THEN
    IF NEW.retirada_chave IS NOT NULL THEN
      IF OLD.situacao NOT IN ('PRONTA_PARA_RETIRADA','RECUSADA_AGUARDANDO_RETIRADA')
         OR NEW.situacao <> 'ENCERRADA'
         OR NEW.retirada_por IS DISTINCT FROM usuario
         OR current_setting('app.current_perfil', true) NOT IN ('ADMINISTRADOR','OPERACIONAL')
         OR NOT public.korus_authorization_contexto_atual_valido()
         OR NOT ((OLD.situacao = 'PRONTA_PARA_RETIRADA'
             AND NEW.motivo_encerramento = 'REPARO_REALIZADO')
           OR (OLD.situacao = 'RECUSADA_AGUARDANDO_RETIRADA'
             AND NEW.motivo_encerramento = 'ORCAMENTO_RECUSADO'))
         OR NOT EXISTS (SELECT 1 FROM public.ordens_servico_custodia_eventos c
           WHERE c.os_id = OLD.id AND c.tipo = 'ENTREGA_CLIENTE'
             AND c.xmin::TEXT = xid_atual
             AND c.ocorrido_em = NEW.retirada_em
             AND c.responsavel_usuario_id = NEW.retirada_por) THEN
        RAISE EXCEPTION 'retirada exige entrega física e motivo correspondente'
          USING ERRCODE = '23514';
      END IF;
    ELSIF ROW(NEW.retirada_em,NEW.retirada_por,NEW.recebedor_identificacao)
      IS DISTINCT FROM ROW(OLD.retirada_em,OLD.retirada_por,
        OLD.recebedor_identificacao) THEN
      RAISE EXCEPTION 'retirada exige comando próprio' USING ERRCODE = '23514';
    END IF;
  ELSIF ROW(NEW.retirada_chave,NEW.retirada_em,NEW.retirada_por,
    NEW.recebedor_identificacao) IS DISTINCT FROM
    ROW(OLD.retirada_chave,OLD.retirada_em,OLD.retirada_por,
      OLD.recebedor_identificacao) THEN
    RAISE EXCEPTION 'retirada imutável' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_validar_conclusao_retirada() FROM PUBLIC, korus_runtime;
CREATE TRIGGER os_validar_conclusao_retirada BEFORE UPDATE ON public.ordens_servico
  FOR EACH ROW EXECUTE FUNCTION public.korus_os_validar_conclusao_retirada();

CREATE OR REPLACE FUNCTION public.korus_os_limitar_insert_runtime() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE os public.ordens_servico%ROWTYPE;
  xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
  proxima INTEGER;
BEGIN
  IF session_user <> 'korus_runtime' THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'ordens_servico' THEN
    IF NEW.situacao <> 'RECEBIDA' OR NEW.motivo_encerramento IS NOT NULL
       OR NEW.conclusao_chave IS NOT NULL OR NEW.conclusao_numero_versao IS NOT NULL
       OR NEW.conclusao_em IS NOT NULL OR NEW.conclusao_por IS NOT NULL
       OR NEW.resultado_tecnico IS NOT NULL OR NEW.condicao_final IS NOT NULL
       OR NEW.garantia_proposta_id IS NOT NULL OR NEW.garantia_termos IS NOT NULL
       OR NEW.retirada_chave IS NOT NULL OR NEW.retirada_em IS NOT NULL
       OR NEW.retirada_por IS NOT NULL OR NEW.recebedor_identificacao IS NOT NULL THEN
      RAISE EXCEPTION 'OS deve nascer RECEBIDA' USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT * INTO os FROM public.ordens_servico WHERE id = NEW.os_id FOR UPDATE;
    IF TG_TABLE_NAME = 'ordens_servico_custodia_eventos' THEN
      IF NEW.tipo = 'ENTREGA_CLIENTE' THEN
        IF os.situacao NOT IN ('PRONTA_PARA_RETIRADA', 'RECUSADA_AGUARDANDO_RETIRADA')
         OR NEW.observacao IS NOT NULL
         OR NEW.empresa_id IS DISTINCT FROM os.empresa_id
         OR NEW.filial_id IS DISTINCT FROM os.filial_id
         OR NEW.responsavel_usuario_id IS DISTINCT FROM
           NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
         OR EXISTS (SELECT 1 FROM public.ordens_servico_custodia_eventos c
           WHERE c.os_id = os.id AND c.tipo = 'ENTREGA_CLIENTE') THEN
          RAISE EXCEPTION 'entrega exige custódia aberta na filial'
            USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END IF;
    END IF;
    IF TG_TABLE_NAME IN ('ordens_servico_identificadores',
      'ordens_servico_checklist_itens', 'ordens_servico_custodia_eventos') THEN
      IF os.situacao <> 'RECEBIDA' OR NOT EXISTS
        (SELECT 1 FROM public.ordens_servico WHERE id = NEW.os_id AND xmin::TEXT = xid_atual) THEN
        RAISE EXCEPTION 'entrada imutável após recepção' USING ERRCODE = '23514';
      END IF;
      IF TG_TABLE_NAME = 'ordens_servico_custodia_eventos' THEN
        IF NEW.tipo <> 'RECEBIMENTO_FILIAL' OR NEW.observacao IS NOT NULL THEN
          RAISE EXCEPTION 'custódia exige comando ainda indisponível' USING ERRCODE = '23514';
        END IF;
      END IF;
    ELSIF TG_TABLE_NAME = 'ordens_servico_propostas' THEN
      SELECT COALESCE(max(numero_versao), 0) + 1 INTO proxima
        FROM public.ordens_servico_propostas WHERE os_id = NEW.os_id;
      IF NEW.numero_versao <> proxima OR
        (proxima = 1 AND os.situacao NOT IN ('RECEBIDA', 'EM_DIAGNOSTICO')) OR
        (proxima > 1 AND (os.situacao <> 'AGUARDANDO_DECISAO'
          OR NOT EXISTS (SELECT 1 FROM public.ordens_servico
            WHERE id = NEW.os_id AND xmin::TEXT = xid_atual)
          OR EXISTS (SELECT 1 FROM public.ordens_servico_propostas
            WHERE os_id = NEW.os_id AND situacao <> 'SUBSTITUIDA'))) THEN
        RAISE EXCEPTION 'publicação de versão inválida' USING ERRCODE = '23514';
      END IF;
    ELSIF TG_TABLE_NAME = 'ordens_servico_recibo_eventos' THEN
      IF NOT EXISTS (SELECT 1 FROM public.ordens_servico
          WHERE id = NEW.os_id AND xmin::TEXT = xid_atual)
         OR NEW.versao <> (SELECT COALESCE(max(versao), 0) + 1
           FROM public.ordens_servico_recibo_eventos WHERE os_id = NEW.os_id)
         OR (NEW.versao = 1 AND os.situacao <> 'RECEBIDA')
         OR (NEW.versao > 1 AND os.situacao NOT IN
           ('AGUARDANDO_DECISAO', 'AUTORIZADA', 'RECUSADA_AGUARDANDO_RETIRADA',
            'PRONTA_PARA_RETIRADA', 'ENCERRADA')) THEN
        RAISE EXCEPTION 'recibo exige mutação correspondente na mesma transação'
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.korus_os_limitar_transicao_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
  perfil TEXT := current_setting('app.current_perfil', true);
  usuario UUID := NULLIF(current_setting('app.current_usuario_id', true), '')::UUID;
  autorizado BOOLEAN;
  autorizado_proposta BOOLEAN;
BEGIN
  IF current_user <> 'korus_runtime' THEN RETURN NEW; END IF;
  IF NEW.situacao IS NOT DISTINCT FROM OLD.situacao
     AND NEW.motivo_encerramento IS NOT DISTINCT FROM OLD.motivo_encerramento THEN
    IF NEW.tecnico_usuario_id IS DISTINCT FROM OLD.tecnico_usuario_id
       OR NEW.tecnico_atribuido_por IS DISTINCT FROM OLD.tecnico_atribuido_por
       OR NEW.tecnico_atribuido_em IS DISTINCT FROM OLD.tecnico_atribuido_em THEN
      RETURN NEW;
    END IF;
    IF OLD.situacao = 'AGUARDANDO_DECISAO'
       AND NEW.situacao = 'AGUARDANDO_DECISAO'
       AND EXISTS (
         SELECT 1 FROM public.ordens_servico_propostas p
         WHERE p.os_id = OLD.id AND p.empresa_id = OLD.empresa_id
           AND p.filial_id = OLD.filial_id AND p.situacao = 'SUBSTITUIDA'
           AND p.xmin::TEXT = xid_atual
           AND p.numero_versao = (
             SELECT max(numero_versao)
             FROM public.ordens_servico_propostas
             WHERE os_id = OLD.id
           )
       ) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'transição exige comando autorizado e auditado'
        USING ERRCODE = '23514';
  END IF;
  IF (NEW.motivo_encerramento IS DISTINCT FROM OLD.motivo_encerramento
       AND NOT (NEW.situacao = 'ENCERRADA' AND OLD.motivo_encerramento IS NULL
         AND NEW.motivo_encerramento = CASE WHEN OLD.situacao = 'PRONTA_PARA_RETIRADA'
           THEN 'REPARO_REALIZADO'::public.ordem_servico_motivo_encerramento
           ELSE 'ORCAMENTO_RECUSADO'::public.ordem_servico_motivo_encerramento END))
     OR NOT public.korus_authorization_contexto_atual_valido() THEN
    RAISE EXCEPTION 'transição exige comando autorizado e auditado'
        USING ERRCODE = '23514';
  END IF;

  autorizado_proposta := perfil IN ('ADMINISTRADOR', 'OPERACIONAL');
  autorizado := perfil = 'ADMINISTRADOR'
    OR (perfil = 'OPERACIONAL' AND OLD.tecnico_usuario_id = usuario);

  IF NOT (
    (OLD.situacao IN ('RECEBIDA', 'EM_DIAGNOSTICO')
      AND NEW.situacao = 'AGUARDANDO_DECISAO'
      AND EXISTS (SELECT 1 FROM public.ordens_servico_propostas p
        WHERE p.os_id = OLD.id AND p.empresa_id = OLD.empresa_id
          AND p.filial_id = OLD.filial_id AND p.numero_versao = 1
          AND p.situacao = 'AGUARDANDO_DECISAO'
          AND p.xmin::TEXT = xid_atual)
      AND autorizado_proposta)
    OR (OLD.situacao IN ('AGUARDANDO_DECISAO', 'AUTORIZADA', 'EM_EXECUCAO')
      AND NEW.situacao = 'AGUARDANDO_DECISAO'
      AND EXISTS (SELECT 1 FROM public.ordens_servico_propostas p
        WHERE p.os_id = OLD.id AND p.empresa_id = OLD.empresa_id
          AND p.filial_id = OLD.filial_id AND p.situacao = 'SUBSTITUIDA'
          AND p.xmin::TEXT = xid_atual
          AND p.numero_versao = (SELECT max(numero_versao)
            FROM public.ordens_servico_propostas WHERE os_id = OLD.id))
      AND autorizado_proposta)
    OR (OLD.situacao = 'RECEBIDA' AND NEW.situacao = 'EM_DIAGNOSTICO'
      AND autorizado)
    OR (OLD.situacao = 'AUTORIZADA' AND NEW.situacao = 'EM_EXECUCAO'
      AND autorizado)
    OR (OLD.situacao IN ('AUTORIZADA', 'EM_EXECUCAO')
      AND NEW.situacao = 'EM_TERCEIRO' AND autorizado
      AND EXISTS (SELECT 1 FROM public.ordens_servico_custodia_terceiros e
        WHERE e.os_id = OLD.id AND e.tipo = 'SAIDA_TERCEIRO'
          AND e.xmin::TEXT = xid_atual))
    OR (OLD.situacao = 'EM_TERCEIRO' AND NEW.situacao = 'EM_EXECUCAO'
      AND autorizado
      AND EXISTS (SELECT 1 FROM public.ordens_servico_custodia_terceiros e
        WHERE e.os_id = OLD.id AND e.tipo = 'RETORNO_FILIAL'
          AND e.xmin::TEXT = xid_atual))
    OR (OLD.situacao = 'EM_EXECUCAO' AND NEW.situacao = 'PRONTA_PARA_RETIRADA'
      AND autorizado AND NEW.conclusao_chave IS NOT NULL)
    OR (OLD.situacao IN ('PRONTA_PARA_RETIRADA', 'RECUSADA_AGUARDANDO_RETIRADA')
      AND NEW.situacao = 'ENCERRADA' AND autorizado_proposta
      AND NEW.retirada_chave IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.ordens_servico_custodia_eventos c
        WHERE c.os_id = OLD.id AND c.tipo = 'ENTREGA_CLIENTE'
          AND c.xmin::TEXT = xid_atual))
  ) THEN
    RAISE EXCEPTION 'transição exige comando autorizado e auditado'
        USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.korus_os_conferir_agregado(os_uuid UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  os public.ordens_servico%ROWTYPE;
  p public.ordens_servico_propostas%ROWTYPE;
  d public.ordens_servico_decisoes%ROWTYPE;
  r public.ordens_servico_recibo_eventos%ROWTYPE;
  a public.eventos_auditoria%ROWTYPE;
  anterior public.ordens_servico_recibo_eventos%ROWTYPE;
  qtd INTEGER; n_propostas INTEGER; n_decisoes INTEGER; versao_esperada INTEGER;
  total NUMERIC; esperado JSONB; conteudo JSONB; acao_esperada TEXT;
  pecas_aplicadas JSONB;
BEGIN
  SELECT * INTO STRICT os FROM public.ordens_servico WHERE id = os_uuid;
  IF NOT public.korus_os_cpf_valido(os.cpf::TEXT)
     OR (os.marca IS NULL AND os.modelo IS NULL AND NOT EXISTS
       (SELECT 1 FROM public.ordens_servico_identificadores WHERE os_id = os.id)) THEN
    RAISE EXCEPTION 'OS: cadastro inválido' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO qtd FROM public.ordens_servico_checklist_itens WHERE os_id = os.id;
  IF qtd NOT BETWEEN 1 AND 50 OR EXISTS (SELECT 1 FROM public.ordens_servico_checklist_itens
      WHERE os_id = os.id AND sequencia > qtd)
     OR (SELECT count(*) FROM public.ordens_servico_identificadores WHERE os_id = os.id) > 5 THEN
    RAISE EXCEPTION 'OS: checklist ou identificadores incompletos' USING ERRCODE = '23514';
  END IF;
  IF (SELECT count(*) FROM public.ordens_servico_custodia_eventos WHERE os_id = os.id)
       <> 1 + (os.retirada_chave IS NOT NULL)::INTEGER
     OR NOT EXISTS (SELECT 1 FROM public.ordens_servico_custodia_eventos
       WHERE os_id = os.id AND tipo = 'RECEBIMENTO_FILIAL' AND responsavel_usuario_id = os.aberta_por) THEN
    RAISE EXCEPTION 'OS: custódia inicial obrigatória e única' USING ERRCODE = '23514';
  END IF;
  IF (os.situacao = 'ENCERRADA') IS DISTINCT FROM (os.retirada_chave IS NOT NULL)
     OR (os.situacao IN ('PRONTA_PARA_RETIRADA', 'ENCERRADA')
         AND os.motivo_encerramento IS DISTINCT FROM 'ORCAMENTO_RECUSADO'
         AND os.conclusao_chave IS NULL)
     OR (os.retirada_chave IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.ordens_servico_custodia_eventos c
       WHERE c.os_id = os.id AND c.tipo = 'ENTREGA_CLIENTE'
         AND c.ocorrido_em = os.retirada_em
         AND c.responsavel_usuario_id = os.retirada_por)) THEN
    RAISE EXCEPTION 'OS: conclusão ou entrega incompatível' USING ERRCODE = '23514';
  END IF;
  SELECT count(*) INTO n_propostas FROM public.ordens_servico_propostas WHERE os_id = os.id;
  SELECT count(*) INTO n_decisoes FROM public.ordens_servico_decisoes WHERE os_id = os.id;
  IF (n_propostas = 0 AND os.situacao NOT IN ('RECEBIDA', 'EM_DIAGNOSTICO'))
     OR (n_propostas > 0 AND os.situacao IN ('RECEBIDA', 'EM_DIAGNOSTICO'))
     OR n_decisoes > n_propostas THEN
    RAISE EXCEPTION 'OS: propostas incompatíveis com estado' USING ERRCODE = '23514';
  END IF;
  versao_esperada := 0;
  FOR p IN SELECT * FROM public.ordens_servico_propostas WHERE os_id = os.id
      ORDER BY numero_versao LOOP
    versao_esperada := versao_esperada + 1;
    IF p.numero_versao <> versao_esperada OR p.taxa_diagnostico IS NOT NULL
       OR p.taxa_diagnostico_autorizada_previamente IS NOT NULL THEN
      RAISE EXCEPTION 'OS: sequência ou taxa da proposta inválida' USING ERRCODE = '23514';
    END IF;
    SELECT count(*), COALESCE(sum(i.quantidade::NUMERIC * i.valor_unitario), 0)
      INTO qtd, total FROM public.ordens_servico_proposta_itens i WHERE i.proposta_id = p.id;
    IF (p.tipo = 'ORCAMENTO' AND (qtd NOT BETWEEN 1 AND 100 OR total <> p.valor_total))
       OR (p.tipo = 'PRECO_ACORDADO' AND qtd <> 0)
       OR EXISTS (SELECT 1 FROM public.ordens_servico_proposta_itens
          WHERE proposta_id = p.id AND sequencia > qtd) THEN
      RAISE EXCEPTION 'OS: itens ou total da proposta inconsistentes' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO d FROM public.ordens_servico_decisoes WHERE proposta_id = p.id;
    IF d.id IS NOT NULL AND (d.numero_versao <> p.numero_versao
       OR d.empresa_id <> p.empresa_id OR d.filial_id <> p.filial_id
       OR d.os_id <> p.os_id OR d.tipo NOT IN ('AUTORIZADA', 'RECUSADA')) THEN
      RAISE EXCEPTION 'OS: decisão incompatível com proposta' USING ERRCODE = '23514';
    END IF;
    IF p.numero_versao < n_propostas THEN
      IF p.situacao <> 'SUBSTITUIDA' OR (d.id IS NOT NULL AND d.tipo = 'RECUSADA') THEN
        RAISE EXCEPTION 'OS: versão anterior deve estar substituída' USING ERRCODE = '23514';
      END IF;
    ELSIF (p.situacao = 'AGUARDANDO_DECISAO' AND (os.situacao <> 'AGUARDANDO_DECISAO' OR d.id IS NOT NULL))
       OR (p.situacao = 'AUTORIZADA' AND (os.situacao NOT IN
         ('AUTORIZADA', 'EM_EXECUCAO', 'EM_TERCEIRO', 'PRONTA_PARA_RETIRADA', 'ENCERRADA')
          OR d.tipo IS DISTINCT FROM 'AUTORIZADA'))
       OR (p.situacao = 'RECUSADA' AND (os.situacao NOT IN
         ('RECUSADA_AGUARDANDO_RETIRADA', 'ENCERRADA') OR d.tipo IS DISTINCT FROM 'RECUSADA'))
       OR p.situacao IN ('RASCUNHO', 'SUBSTITUIDA') THEN
      RAISE EXCEPTION 'OS: versão vigente e estado incompatíveis' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  IF versao_esperada <> n_propostas OR
     (SELECT count(*) FROM public.ordens_servico_recibo_eventos WHERE os_id = os.id)
       <> 1 + n_propostas + n_decisoes
         + (os.conclusao_chave IS NOT NULL)::INTEGER
         + (os.retirada_chave IS NOT NULL)::INTEGER OR
     (SELECT count(*) FROM public.eventos_auditoria WHERE entidade = 'ORDEM_SERVICO'
       AND entidade_id = os.id) <> 1 + n_propostas + n_decisoes
         + (os.conclusao_chave IS NOT NULL)::INTEGER
         + (os.retirada_chave IS NOT NULL)::INTEGER THEN
    RAISE EXCEPTION 'OS: recibo e auditoria obrigatórios por comando' USING ERRCODE = '23514';
  END IF;
  versao_esperada := 0;
  FOR r IN SELECT * FROM public.ordens_servico_recibo_eventos WHERE os_id = os.id
      ORDER BY versao LOOP
    versao_esperada := versao_esperada + 1;
    IF r.versao <> versao_esperada OR jsonb_typeof(r.conteudo->'custodiaAbertaEm') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'OS: sequência ou data do recibo inválida' USING ERRCODE = '23514';
    END IF;
    BEGIN
      PERFORM (r.conteudo->>'custodiaAbertaEm')::TIMESTAMPTZ;
    EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
      RAISE EXCEPTION 'OS: data do recibo inválida' USING ERRCODE = '23514';
    END;
    IF r.versao = 1 THEN
      acao_esperada := 'ABRIR_OS_RECEPCAO';
      esperado := public.korus_os_conteudo_recibo(os.id, 1);
      IF r.gerado_por IS DISTINCT FROM os.aberta_por THEN
        RAISE EXCEPTION 'OS: autor do recibo inicial inválido' USING ERRCODE = '23514';
      END IF;
    ELSIF r.versao = 2 THEN
      acao_esperada := 'PUBLICAR_PROPOSTA_OS';
      esperado := public.korus_os_conteudo_recibo(os.id, 2);
      SELECT * INTO p FROM public.ordens_servico_propostas WHERE os_id = os.id AND numero_versao = 1;
      IF r.gerado_por IS DISTINCT FROM p.publicada_por THEN
        RAISE EXCEPTION 'OS: autor da publicação inicial inválido' USING ERRCODE = '23514';
      END IF;
    ELSIF r.conteudo ? 'retirada' THEN
      acao_esperada := 'REGISTRAR_RETIRADA_OS';
      SELECT * INTO anterior FROM public.ordens_servico_recibo_eventos
        WHERE os_id = os.id AND versao = r.versao - 1;
      IF anterior.id IS NULL OR os.retirada_chave IS NULL
         OR r.gerado_por IS DISTINCT FROM os.retirada_por THEN
        RAISE EXCEPTION 'OS: retirada do recibo ausente' USING ERRCODE = '23514';
      END IF;
      esperado := anterior.conteudo - 'custodiaAbertaEm'
        || jsonb_build_object('situacao','ENCERRADA',
          'motivoEncerramento',os.motivo_encerramento,
          'retirada',jsonb_build_object(
            'recebedorIdentificacao',os.recebedor_identificacao,
            'entregueEm',to_char(os.retirada_em AT TIME ZONE 'UTC',
              'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'entreguePor',os.retirada_por,
            'custodiaEventoId',(SELECT id FROM public.ordens_servico_custodia_eventos
              WHERE os_id = os.id AND tipo = 'ENTREGA_CLIENTE')))
        || CASE WHEN os.motivo_encerramento = 'REPARO_REALIZADO'
          THEN jsonb_build_object('garantia',jsonb_build_object(
            'propostaId',os.garantia_proposta_id,
            'termos',os.garantia_termos,
            'inicioEm',to_char(os.retirada_em AT TIME ZONE 'UTC',
              'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
          ELSE '{}'::JSONB END;
    ELSIF r.conteudo ? 'conclusao' THEN
      acao_esperada := 'CONCLUIR_SERVICO_OS';
      SELECT * INTO anterior FROM public.ordens_servico_recibo_eventos
        WHERE os_id = os.id AND versao = r.versao - 1;
      IF anterior.id IS NULL OR os.conclusao_chave IS NULL
         OR r.gerado_por IS DISTINCT FROM os.conclusao_por THEN
        RAISE EXCEPTION 'OS: conclusão do recibo ausente' USING ERRCODE = '23514';
      END IF;
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'usoId', x.id, 'produtoId', x.produto_id,
          'numeroVersao', x.numero_versao,
          'quantidadeAplicada', x.quantidade_aplicada)
        ORDER BY x.ocorrido_em, x.id), '[]'::JSONB)
      INTO pecas_aplicadas FROM (
        SELECT u.id, u.produto_id, u.numero_versao, u.ocorrido_em,
          u.quantidade - COALESCE((SELECT sum(e.quantidade)
            FROM public.ordens_servico_pecas_estornos e WHERE e.uso_id = u.id), 0)
            AS quantidade_aplicada
        FROM public.ordens_servico_pecas_utilizadas u
        WHERE u.os_id = os.id
      ) x WHERE x.quantidade_aplicada > 0;
      esperado := anterior.conteudo - 'custodiaAbertaEm'
        || jsonb_build_object('situacao','PRONTA_PARA_RETIRADA',
          'conclusao',jsonb_build_object(
            'numeroVersao',os.conclusao_numero_versao,
            'resultadoTecnico',os.resultado_tecnico,
            'condicaoFinal',os.condicao_final,
            'concluidaEm',to_char(os.conclusao_em AT TIME ZONE 'UTC',
              'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'pecasAplicadas',pecas_aplicadas),
          'garantia',jsonb_build_object('propostaId',os.garantia_proposta_id,
            'termos',os.garantia_termos,'inicioEm',NULL));
    ELSIF r.conteudo ? 'decisao' THEN
      acao_esperada := 'DECIDIR_PROPOSTA_OS';
      SELECT * INTO d FROM public.ordens_servico_decisoes
        WHERE os_id = os.id AND numero_versao = (r.conteudo #>> '{decisao,numeroVersao}')::INTEGER;
      SELECT * INTO anterior FROM public.ordens_servico_recibo_eventos
        WHERE os_id = os.id AND versao = r.versao - 1;
      IF d.id IS NULL OR anterior.id IS NULL OR r.gerado_por IS DISTINCT FROM d.usuario_id THEN
        RAISE EXCEPTION 'OS: decisão do recibo ausente' USING ERRCODE = '23514';
      END IF;
      esperado := anterior.conteudo - 'custodiaAbertaEm'
        || jsonb_build_object('situacao', CASE WHEN d.tipo = 'AUTORIZADA'
          THEN 'AUTORIZADA' ELSE 'RECUSADA_AGUARDANDO_RETIRADA' END,
          'decisao', jsonb_build_object('tipo', d.tipo, 'origem', d.origem,
            'numeroVersao', d.numero_versao, 'usuarioId', d.usuario_id,
            'clienteIdentificacao', d.cliente_identificacao,
            'referenciaManifestacao', d.referencia_manifestacao,
            'decididaEm', to_char(d.decidida_em AT TIME ZONE 'UTC',
              'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
    ELSE
      acao_esperada := 'PUBLICAR_PROPOSTA_OS';
      SELECT * INTO p FROM public.ordens_servico_propostas
        WHERE id = NULLIF(r.conteudo #>> '{proposta,id}', '')::UUID;
      -- O id da proposta não aparece no snapshot legado; versões seguintes
      -- são identificadas pelo número imutável.
      IF p.id IS NULL THEN
        SELECT * INTO p FROM public.ordens_servico_propostas WHERE os_id = os.id
          AND numero_versao = (r.conteudo #>> '{proposta,numeroVersao}')::INTEGER;
      END IF;
      IF p.id IS NULL OR p.os_id <> os.id OR p.numero_versao <= 1
         OR r.gerado_por IS DISTINCT FROM p.publicada_por THEN
        RAISE EXCEPTION 'OS: publicação do recibo inválida' USING ERRCODE = '23514';
      END IF;
      esperado := public.korus_os_conteudo_recibo(os.id, 1)
        || jsonb_build_object('situacao', 'AGUARDANDO_DECISAO',
          'proposta', public.korus_os_snapshot_proposta(p.id));
    END IF;
    conteudo := jsonb_set(r.conteudo - 'custodiaAbertaEm', '{aparelho,identificadores}',
      COALESCE((SELECT jsonb_agg(e ORDER BY e->>'tipo', e->>'valor')
        FROM jsonb_array_elements(r.conteudo #> '{aparelho,identificadores}') e), '[]'::JSONB));
    IF conteudo IS DISTINCT FROM esperado THEN
      RAISE EXCEPTION 'OS: conteúdo do recibo inconsistente' USING ERRCODE = '23514';
    END IF;
    BEGIN
      SELECT * INTO STRICT a FROM public.eventos_auditoria ea
        WHERE ea.entidade = 'ORDEM_SERVICO' AND ea.entidade_id = os.id
          AND ea.acao = acao_esperada
          AND ((r.versao = 1 AND ea.acao = 'ABRIR_OS_RECEPCAO')
            OR (r.versao = 2 AND ea.acao = 'PUBLICAR_PROPOSTA_OS'
              AND ea.depois #>> '{proposta,numeroVersao}' = '1'
              AND NOT (ea.depois ? 'recibo'))
            OR (r.versao > 2 AND ea.depois #>> '{recibo,versao}' = r.versao::TEXT));
    EXCEPTION WHEN NO_DATA_FOUND OR TOO_MANY_ROWS THEN
      RAISE EXCEPTION 'OS: recibo exige evento de auditoria único'
        USING ERRCODE = '23514';
    END;
    IF a.empresa_id IS DISTINCT FROM os.empresa_id
       OR a.filial_id IS DISTINCT FROM os.filial_id
       OR a.escopo IS DISTINCT FROM 'OPERACIONAL'
       OR a.resultado IS DISTINCT FROM 'SUCESSO'
       OR (r.versao <= 2 AND (a.ator_tipo IS DISTINCT FROM 'USUARIO'
         OR a.ator_usuario_id IS DISTINCT FROM r.gerado_por
         OR a.ator_identificador_tecnico IS NOT NULL
         OR a.antes IS DISTINCT FROM CASE WHEN r.versao = 1 THEN '{}'::JSONB
           ELSE jsonb_build_object('situacao', a.antes->>'situacao') END
         OR (r.versao = 2 AND (a.antes->>'situacao' IS NULL
           OR a.antes->>'situacao' NOT IN ('RECEBIDA','EM_DIAGNOSTICO')))
         OR a.depois IS DISTINCT FROM public.korus_os_conteudo_auditoria(os.id, r.versao)))
       OR (r.versao > 2 AND acao_esperada = 'PUBLICAR_PROPOSTA_OS' AND
         (a.ator_tipo IS DISTINCT FROM 'USUARIO'
          OR a.ator_usuario_id IS DISTINCT FROM r.gerado_por
          OR a.ator_identificador_tecnico IS NOT NULL
          OR a.antes IS DISTINCT FROM jsonb_build_object('situacao', a.antes->>'situacao')
          OR a.antes->>'situacao' IS NULL
          OR a.antes->>'situacao' NOT IN ('AGUARDANDO_DECISAO','AUTORIZADA','EM_EXECUCAO')
          OR a.depois IS DISTINCT FROM jsonb_build_object('situacao','AGUARDANDO_DECISAO',
            'recibo',jsonb_build_object('versao',r.versao),
            'proposta',jsonb_build_object('id',p.id,'numeroVersao',p.numero_versao,
              'tipo',p.tipo,'valorTotal',p.valor_total::TEXT,
              'quantidadeItens',(SELECT count(*) FROM public.ordens_servico_proposta_itens
                WHERE proposta_id = p.id)),
            'linksRevogados',COALESCE((SELECT jsonb_agg(l.id ORDER BY l.id)
              FROM public.ordens_servico_links_decisao l
              WHERE l.os_id = os.id AND l.numero_versao = p.numero_versao - 1
                AND l.revogada_por_versao = p.numero_versao), '[]'::JSONB))))
       OR (r.versao > 2 AND acao_esperada = 'DECIDIR_PROPOSTA_OS' AND
         (a.ator_tipo IS DISTINCT FROM CASE WHEN d.origem = 'LINK' THEN 'SISTEMA'::public.ator_auditoria_tipo
           ELSE 'USUARIO'::public.ator_auditoria_tipo END
          OR a.ator_usuario_id IS DISTINCT FROM d.usuario_id
          OR a.ator_identificador_tecnico IS DISTINCT FROM
            CASE WHEN d.origem = 'LINK' THEN 'os.public_link' ELSE NULL END
          OR a.antes IS DISTINCT FROM '{"situacao":"AGUARDANDO_DECISAO"}'::JSONB
          OR a.depois IS DISTINCT FROM jsonb_build_object('situacao',
            CASE WHEN d.tipo = 'AUTORIZADA' THEN 'AUTORIZADA' ELSE 'RECUSADA_AGUARDANDO_RETIRADA' END,
            'recibo',jsonb_build_object('versao',r.versao),
            'proposta',jsonb_build_object('id',d.proposta_id,'numeroVersao',d.numero_versao),
            'decisao',jsonb_build_object('tipo',d.tipo,'origem',d.origem)))) THEN
      RAISE EXCEPTION 'OS: conteúdo da auditoria inconsistente' USING ERRCODE = '23514';
    END IF;
    IF acao_esperada IN ('CONCLUIR_SERVICO_OS','REGISTRAR_RETIRADA_OS')
       AND (a.ator_tipo IS DISTINCT FROM 'USUARIO'
         OR a.ator_usuario_id IS DISTINCT FROM r.gerado_por
         OR a.ator_identificador_tecnico IS NOT NULL
         OR a.antes IS DISTINCT FROM jsonb_build_object('situacao',
           CASE WHEN acao_esperada = 'CONCLUIR_SERVICO_OS' THEN 'EM_EXECUCAO'
             WHEN os.motivo_encerramento = 'REPARO_REALIZADO'
               THEN 'PRONTA_PARA_RETIRADA'
             ELSE 'RECUSADA_AGUARDANDO_RETIRADA' END)
         OR a.depois IS DISTINCT FROM (CASE
           WHEN acao_esperada = 'CONCLUIR_SERVICO_OS' THEN
             jsonb_build_object('situacao','PRONTA_PARA_RETIRADA',
               'recibo',jsonb_build_object('versao',r.versao),
               'proposta',jsonb_build_object('id',os.garantia_proposta_id,
                 'numeroVersao',os.conclusao_numero_versao))
           ELSE jsonb_build_object('situacao','ENCERRADA',
             'motivoEncerramento',os.motivo_encerramento,
             'recibo',jsonb_build_object('versao',r.versao),
             'custodiaEventoId',(SELECT id FROM public.ordens_servico_custodia_eventos
               WHERE os_id = os.id AND tipo = 'ENTREGA_CLIENTE')) END)) THEN
      RAISE EXCEPTION 'OS: auditoria da conclusão ou retirada inconsistente'
        USING ERRCODE = '23514';
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.korus_os_conferir_commit_runtime() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE os_uuid UUID; xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
  recibo_versao INTEGER;
BEGIN
  IF session_user <> 'korus_runtime' THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME = 'eventos_auditoria' THEN
    IF NEW.entidade IN ('ORDEM_SERVICO_TECNICO', 'ORDEM_SERVICO_CUSTODIA') THEN
      RETURN NULL;
    END IF;
    IF NEW.entidade NOT IN ('ORDEM_SERVICO', 'ORDEM_SERVICO_LINK')
       AND NEW.acao NOT IN ('ABRIR_OS_RECEPCAO', 'PUBLICAR_PROPOSTA_OS',
         'DECIDIR_PROPOSTA_OS', 'EMITIR_LINK_OS', 'REVOGAR_LINK_OS',
         'CONCLUIR_SERVICO_OS', 'REGISTRAR_RETIRADA_OS') THEN
      RETURN NULL;
    END IF;
    IF NEW.entidade = 'ORDEM_SERVICO_LINK' AND NEW.acao IN
      ('EMITIR_LINK_OS', 'REVOGAR_LINK_OS') THEN
      IF NOT EXISTS (SELECT 1 FROM public.ordens_servico_links_decisao l
        WHERE l.id = NEW.entidade_id AND l.empresa_id = NEW.empresa_id
          AND l.filial_id = NEW.filial_id AND l.xmin::TEXT = xid_atual
          AND NEW.ator_tipo = 'USUARIO' AND NEW.ator_identificador_tecnico IS NULL
          AND NEW.escopo = 'OPERACIONAL' AND NEW.resultado = 'SUCESSO'
          AND NEW.antes = '{}'::JSONB
          AND NEW.depois = jsonb_build_object('osId',l.os_id,
            'propostaId',l.proposta_id,'numeroVersao',l.numero_versao)
            || CASE WHEN NEW.acao = 'EMITIR_LINK_OS'
              THEN jsonb_build_object('expiraEm',l.expira_em) ELSE '{}'::JSONB END
          AND ((NEW.acao = 'EMITIR_LINK_OS' AND NEW.ator_usuario_id = l.emitido_por
              AND l.consumido_em IS NULL AND l.chave_revogacao IS NULL
              AND l.revogada_por_versao IS NULL)
            OR (NEW.acao = 'REVOGAR_LINK_OS' AND l.revogado_em IS NOT NULL
              AND l.chave_revogacao IS NOT NULL AND l.revogada_por_versao IS NULL))) THEN
        RAISE EXCEPTION 'auditoria de link exige mutação na mesma transação'
          USING ERRCODE = '23514';
      END IF;
      RETURN NULL;
    END IF;
    IF NEW.entidade <> 'ORDEM_SERVICO' OR NEW.acao NOT IN
      ('ABRIR_OS_RECEPCAO', 'PUBLICAR_PROPOSTA_OS', 'DECIDIR_PROPOSTA_OS',
       'CONCLUIR_SERVICO_OS', 'REGISTRAR_RETIRADA_OS') THEN
      RAISE EXCEPTION 'evento OS não suportado' USING ERRCODE = '23514';
    END IF;
    os_uuid := NEW.entidade_id;
    recibo_versao := CASE WHEN NEW.acao = 'ABRIR_OS_RECEPCAO' THEN 1
      WHEN NEW.acao = 'PUBLICAR_PROPOSTA_OS' AND
        NOT (NEW.depois ? 'recibo') THEN 2
      ELSE (NEW.depois #>> '{recibo,versao}')::INTEGER END;
    IF NOT EXISTS (SELECT 1 FROM public.ordens_servico_recibo_eventos r
      WHERE r.os_id = os_uuid AND r.versao = recibo_versao AND r.xmin::TEXT = xid_atual) THEN
      RAISE EXCEPTION 'auditoria OS exige recibo na mesma transação' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF TG_TABLE_NAME = 'ordens_servico' THEN os_uuid := NEW.id;
    ELSE os_uuid := NEW.os_id; END IF;
  END IF;
  PERFORM public.korus_os_conferir_agregado(os_uuid);
  IF TG_TABLE_NAME = 'ordens_servico' AND TG_OP = 'UPDATE' THEN
    IF NEW.situacao IS NOT DISTINCT FROM OLD.situacao
       OR NEW.situacao IN ('EM_DIAGNOSTICO', 'EM_TERCEIRO', 'EM_EXECUCAO') THEN
      RETURN NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.eventos_auditoria a
      WHERE a.entidade = 'ORDEM_SERVICO' AND a.entidade_id = os_uuid
        AND a.xmin::TEXT = xid_atual
        AND a.acao = CASE WHEN NEW.situacao = 'AGUARDANDO_DECISAO'
          THEN 'PUBLICAR_PROPOSTA_OS'
          WHEN NEW.situacao = 'PRONTA_PARA_RETIRADA' THEN 'CONCLUIR_SERVICO_OS'
          WHEN NEW.situacao = 'ENCERRADA' THEN 'REGISTRAR_RETIRADA_OS'
          ELSE 'DECIDIR_PROPOSTA_OS' END
        AND a.antes = jsonb_build_object('situacao', OLD.situacao)) THEN
      RAISE EXCEPTION 'estado anterior da auditoria difere da transição'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'ordens_servico_recibo_eventos' THEN
    IF NOT EXISTS (SELECT 1 FROM public.eventos_auditoria a
      WHERE a.entidade = 'ORDEM_SERVICO' AND a.entidade_id = os_uuid
        AND a.xmin::TEXT = xid_atual
        AND a.acao = CASE WHEN NEW.versao = 1 THEN 'ABRIR_OS_RECEPCAO'
          WHEN NEW.conteudo ? 'retirada' THEN 'REGISTRAR_RETIRADA_OS'
          WHEN NEW.conteudo ? 'conclusao' THEN 'CONCLUIR_SERVICO_OS'
          WHEN NEW.versao = 2 OR NOT (NEW.conteudo ? 'decisao')
            THEN 'PUBLICAR_PROPOSTA_OS' ELSE 'DECIDIR_PROPOSTA_OS' END) THEN
      RAISE EXCEPTION 'recibo OS exige auditoria na mesma transação' USING ERRCODE = '23514';
    END IF;
    IF (NEW.conteudo->>'custodiaAbertaEm')::TIMESTAMPTZ IS DISTINCT FROM
      (SELECT ocorrido_em FROM public.ordens_servico_custodia_eventos
        WHERE os_id = os_uuid AND tipo = 'RECEBIMENTO_FILIAL') THEN
      RAISE EXCEPTION 'data de custódia do recibo inconsistente' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NULL;
END $$;

COMMIT;
