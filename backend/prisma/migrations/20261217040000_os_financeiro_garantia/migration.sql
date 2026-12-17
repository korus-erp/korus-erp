CREATE TABLE public.ordens_servico_eventos_financeiros (
  id UUID PRIMARY KEY,
  empresa_id UUID NOT NULL,
  filial_id UUID NOT NULL,
  os_id UUID NOT NULL,
  ator_usuario_id UUID NOT NULL REFERENCES public.usuarios(id),
  chave_idempotencia UUID NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('CONSENTIR_DIAGNOSTICO','REVOGAR_DIAGNOSTICO','REDUZIR_DIAGNOSTICO',
    'AJUSTAR_VALOR_SERVICO','DEFINIR_SERVICO_NA_RECUSA','DEVOLVER_PAGAMENTO','RETIFICAR_PAGAMENTO','EXCECAO_RETIRADA')),
  valor NUMERIC(11,2) CHECK (valor >= 0 AND valor <> 'NaN'),
  pagamento_id UUID REFERENCES public.caixa_movimentos(id),
  movimento_id UUID UNIQUE REFERENCES public.caixa_movimentos(id),
  dados JSONB NOT NULL CHECK (jsonb_typeof(dados) = 'object'),
  ocorrido_em TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT os_evento_financeiro_chave_key UNIQUE (empresa_id, chave_idempotencia),
  CONSTRAINT os_evento_financeiro_os_fk FOREIGN KEY (os_id, empresa_id, filial_id)
    REFERENCES public.ordens_servico(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((valor IS NULL) = (tipo IN ('REVOGAR_DIAGNOSTICO','EXCECAO_RETIRADA'))),
  CHECK ((pagamento_id IS NOT NULL) = (tipo IN ('DEVOLVER_PAGAMENTO','RETIFICAR_PAGAMENTO'))),
  CHECK (movimento_id IS NULL OR pagamento_id IS NOT NULL),
  CHECK (tipo <> 'DEVOLVER_PAGAMENTO' OR movimento_id IS NOT NULL)
);
CREATE INDEX os_evento_financeiro_os_idx ON public.ordens_servico_eventos_financeiros(os_id, ocorrido_em, id);
CREATE INDEX os_evento_financeiro_pagamento_idx ON public.ordens_servico_eventos_financeiros(pagamento_id);
ALTER TABLE public.ordens_servico_eventos_financeiros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_eventos_financeiros FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.ordens_servico_eventos_financeiros TO korus_runtime;
CREATE POLICY os_financeiro_migrador ON public.ordens_servico_eventos_financeiros TO korus_migrator USING (true) WITH CHECK (true);
CREATE POLICY os_financeiro_leitura ON public.ordens_servico_eventos_financeiros FOR SELECT TO korus_runtime
  USING (EXISTS (SELECT FROM public.ordens_servico os WHERE os.id = ordens_servico_eventos_financeiros.os_id));
CREATE POLICY os_financeiro_escrita ON public.ordens_servico_eventos_financeiros FOR INSERT TO korus_runtime WITH CHECK (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND ator_usuario_id = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
  AND (current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
    OR (current_setting('app.current_perfil', true) = 'OPERACIONAL' AND tipo IN ('CONSENTIR_DIAGNOSTICO','REVOGAR_DIAGNOSTICO')))
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido());

CREATE POLICY os_auditoria_complementar ON public.eventos_auditoria FOR INSERT TO korus_runtime WITH CHECK (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND ator_usuario_id = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido()
  AND ator_tipo = 'USUARIO' AND escopo = 'OPERACIONAL' AND resultado = 'SUCESSO'
  AND ((entidade = 'OS_GARANTIA' AND (acao = 'REGISTRAR_RETORNO_GARANTIA_OS'
      OR (acao = 'DECIDIR_COBERTURA_GARANTIA_OS' AND current_setting('app.current_perfil', true) = 'ADMINISTRADOR')))
    OR (entidade = 'OS_EVENTO_FINANCEIRO' AND (current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
      OR acao IN ('CONSENTIR_DIAGNOSTICO','REVOGAR_DIAGNOSTICO')))));

CREATE FUNCTION public.korus_os_taxa_no_instante(os_uuid UUID, instante TIMESTAMPTZ) RETURNS NUMERIC
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  SELECT CASE WHEN e.tipo = 'REVOGAR_DIAGNOSTICO' THEN NULL ELSE e.valor END
  FROM public.ordens_servico_eventos_financeiros e
  WHERE e.os_id = os_uuid AND e.ocorrido_em <= instante
    AND e.tipo IN ('CONSENTIR_DIAGNOSTICO','REVOGAR_DIAGNOSTICO','REDUZIR_DIAGNOSTICO')
  ORDER BY e.ocorrido_em DESC, e.id DESC LIMIT 1
$$;

-- O cálculo usa decisões históricas sem conceder leitura direta da tabela ao runtime.
CREATE FUNCTION public.korus_os_estado_financeiro(os_uuid UUID)
RETURNS TABLE (proposta_id UUID, numero_versao INTEGER, valor_devido NUMERIC, recebido_liquido NUMERIC,
  valor_servico NUMERIC, taxa_devida NUMERIC, limite_servico_recusa NUMERIC, pendente_discriminacao BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH base AS (
    SELECT os.*, p.id AS proposta_id, p.numero_versao, p.situacao AS proposta_situacao,
      p.valor_total, p.taxa_diagnostico, anterior.valor_total AS ultima_autorizada,
      recusa.valor AS servico_recusado, ajuste.valor AS servico_ajustado,
      COALESCE((SELECT SUM(m.valor) FROM public.caixa_movimentos m WHERE m.os_id = os.id AND m.tipo = 'PAGAMENTO_OS'), 0)
      - COALESCE((SELECT SUM(e.valor) FROM public.ordens_servico_eventos_financeiros e
        WHERE e.os_id = os.id AND e.tipo IN ('DEVOLVER_PAGAMENTO','RETIFICAR_PAGAMENTO')), 0) AS recebido
    FROM public.ordens_servico os
    LEFT JOIN LATERAL (SELECT p.* FROM public.ordens_servico_propostas p WHERE p.os_id = os.id
      ORDER BY p.numero_versao DESC LIMIT 1) p ON true
    LEFT JOIN LATERAL (SELECT COALESCE(ajuste_anterior.valor, a.valor_total) AS valor_total
      FROM public.ordens_servico_propostas a
      JOIN public.ordens_servico_decisoes d ON d.proposta_id = a.id AND d.tipo = 'AUTORIZADA'
      LEFT JOIN LATERAL (SELECT e.valor FROM public.ordens_servico_eventos_financeiros e WHERE e.os_id = os.id
        AND e.tipo = 'AJUSTAR_VALOR_SERVICO' AND e.dados->>'numeroVersao' = a.numero_versao::TEXT
        ORDER BY e.ocorrido_em DESC, e.id DESC LIMIT 1) ajuste_anterior ON true
      WHERE a.os_id = os.id AND a.numero_versao < p.numero_versao ORDER BY a.numero_versao DESC LIMIT 1) anterior ON true
    LEFT JOIN LATERAL (SELECT e.valor FROM public.ordens_servico_eventos_financeiros e WHERE e.os_id = os.id
      AND e.tipo = 'DEFINIR_SERVICO_NA_RECUSA' ORDER BY e.ocorrido_em DESC, e.id DESC LIMIT 1) recusa ON true
    LEFT JOIN LATERAL (SELECT e.valor FROM public.ordens_servico_eventos_financeiros e WHERE e.os_id = os.id
      AND e.tipo = 'AJUSTAR_VALOR_SERVICO' AND e.dados->>'numeroVersao' = p.numero_versao::TEXT
      ORDER BY e.ocorrido_em DESC, e.id DESC LIMIT 1) ajuste ON true
    WHERE os.id = os_uuid AND (session_user = 'korus_migrator' OR (
      session_user = 'korus_runtime'
      AND os.empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
      AND os.filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
      AND current_setting('app.current_perfil', true) IN ('ADMINISTRADOR','OPERACIONAL')
      AND current_setting('app.current_access', true) = 'READ_WRITE'
      AND public.korus_authorization_contexto_atual_valido()))
  ), valores AS (
    SELECT *, CASE WHEN proposta_situacao = 'AUTORIZADA' THEN COALESCE(servico_ajustado, valor_total)
      WHEN proposta_situacao = 'RECUSADA' THEN COALESCE(servico_recusado, 0)
      WHEN proposta_situacao = 'AGUARDANDO_DECISAO' THEN COALESCE(ultima_autorizada, 0) ELSE 0 END AS servico,
      CASE WHEN proposta_situacao = 'RECUSADA' THEN LEAST(COALESCE(taxa_diagnostico, 0),
         COALESCE(public.korus_os_taxa_no_instante(id, 'infinity'::TIMESTAMPTZ), 0)) ELSE 0 END AS taxa
    FROM base
  )
  SELECT proposta_id, numero_versao, servico + taxa, recebido, servico, taxa, COALESCE(ultima_autorizada, 0),
    (proposta_situacao = 'RECUSADA' AND ultima_autorizada > 0 AND servico_recusado IS NULL) IS TRUE
  FROM valores
$$;

CREATE FUNCTION public.korus_os_validar_evento_financeiro() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE os public.ordens_servico%ROWTYPE;
  pagamento public.caixa_movimentos%ROWTYPE;
  movimento public.caixa_movimentos%ROWTYPE;
  resumo RECORD;
  taxa NUMERIC;
BEGIN
  PERFORM public.korus_os_bloquear_para_recebimento(NEW.empresa_id, NEW.filial_id, NEW.os_id);
  SELECT * INTO STRICT os FROM public.ordens_servico WHERE id = NEW.os_id AND empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id;
  SELECT * INTO STRICT resumo FROM public.korus_os_estado_financeiro(os.id);
  taxa := public.korus_os_taxa_no_instante(os.id, 'infinity'::TIMESTAMPTZ);
  NEW.ocorrido_em := clock_timestamp();
  IF NEW.dados->>'confirmada' IS DISTINCT FROM 'true' OR (NEW.tipo NOT IN ('CONSENTIR_DIAGNOSTICO','REVOGAR_DIAGNOSTICO')
    AND COALESCE(btrim(NEW.dados->>'motivo'), '') = '') THEN
    RAISE EXCEPTION 'evento exige confirmação e fundamentação' USING ERRCODE = '23514';
  END IF;
  CASE NEW.tipo
    WHEN 'CONSENTIR_DIAGNOSTICO' THEN
      IF os.situacao <> 'RECEBIDA' OR NEW.valor <= 0
        OR COALESCE(btrim(NEW.dados->>'clienteIdentificacao'), '') = ''
        OR COALESCE(btrim(NEW.dados->>'textoApresentado'), '') = '' THEN
        RAISE EXCEPTION 'consentimento exige identificação, texto e avaliação ainda não iniciada' USING ERRCODE = '23514';
      END IF;
    WHEN 'REVOGAR_DIAGNOSTICO' THEN
      IF os.situacao <> 'RECEBIDA' OR taxa IS NULL OR taxa <= 0 THEN
        RAISE EXCEPTION 'revogação exige autorização anterior e avaliação ainda não iniciada' USING ERRCODE = '23514';
      END IF;
    WHEN 'REDUZIR_DIAGNOSTICO' THEN
      IF taxa IS NULL OR NEW.valor >= taxa THEN
        RAISE EXCEPTION 'diagnóstico sem taxa a reduzir' USING ERRCODE = '23514';
      END IF;
    WHEN 'AJUSTAR_VALOR_SERVICO' THEN
      IF NEW.valor >= resumo.valor_servico OR NEW.dados->>'numeroVersao' IS DISTINCT FROM resumo.numero_versao::TEXT
        OR NOT EXISTS (SELECT FROM public.ordens_servico_propostas p WHERE p.id = resumo.proposta_id AND p.situacao = 'AUTORIZADA') THEN
        RAISE EXCEPTION 'ajuste deve reduzir o serviço autorizado' USING ERRCODE = '23514';
      END IF;
    WHEN 'DEFINIR_SERVICO_NA_RECUSA' THEN
      IF resumo.limite_servico_recusa <= 0 OR NEW.valor > resumo.limite_servico_recusa
        OR os.situacao <> 'RECUSADA_AGUARDANDO_RETIRADA' THEN
        RAISE EXCEPTION 'valor devido na recusa fora do limite autorizado' USING ERRCODE = '23514';
      END IF;
    WHEN 'EXCECAO_RETIRADA' THEN
      IF os.situacao NOT IN ('PRONTA_PARA_RETIRADA','RECUSADA_AGUARDANDO_RETIRADA')
        OR resumo.pendente_discriminacao OR resumo.valor_devido <= resumo.recebido_liquido THEN
        RAISE EXCEPTION 'exceção exige retirada com dívida discriminada' USING ERRCODE = '23514';
      END IF;
    ELSE
      SELECT * INTO pagamento FROM public.caixa_movimentos m WHERE m.id = NEW.pagamento_id
        AND m.tipo = 'PAGAMENTO_OS' AND m.os_id = os.id AND m.empresa_id = os.empresa_id AND m.filial_id = os.filial_id;
      IF pagamento.id IS NULL OR NEW.valor <= 0 OR NEW.valor > pagamento.valor - COALESCE(
        (SELECT SUM(e.valor) FROM public.ordens_servico_eventos_financeiros e WHERE e.pagamento_id = pagamento.id), 0) THEN
        RAISE EXCEPTION 'compensação excede o pagamento original' USING ERRCODE = '23514';
      END IF;
      IF NEW.tipo = 'DEVOLVER_PAGAMENTO' AND (resumo.pendente_discriminacao
        OR NEW.valor > resumo.recebido_liquido - resumo.valor_devido) THEN
        RAISE EXCEPTION 'não há excedente a devolver' USING ERRCODE = '23514';
      END IF;
      IF NEW.tipo = 'RETIFICAR_PAGAMENTO' AND os.situacao = 'ENCERRADA'
        AND resumo.recebido_liquido - NEW.valor < resumo.valor_devido
        AND NEW.dados->>'confirmaSaldoPendente' IS DISTINCT FROM 'true' THEN
        RAISE EXCEPTION 'confirme o efeito sobre o saldo da OS encerrada' USING ERRCODE = '23514';
      END IF;
      IF NEW.movimento_id IS NOT NULL THEN
        SELECT * INTO movimento FROM public.caixa_movimentos m WHERE m.id = NEW.movimento_id;
        IF movimento.tipo::TEXT IS DISTINCT FROM (CASE WHEN NEW.tipo = 'DEVOLVER_PAGAMENTO' THEN 'DEVOLUCAO_OS' ELSE 'RETIFICACAO_OS' END)
          OR movimento.os_id IS DISTINCT FROM os.id OR movimento.empresa_id IS DISTINCT FROM os.empresa_id
          OR movimento.filial_id IS DISTINCT FROM os.filial_id OR movimento.ator_usuario_id IS DISTINCT FROM NEW.ator_usuario_id
          OR movimento.chave_idempotencia IS DISTINCT FROM NEW.chave_idempotencia
          OR movimento.meio IS DISTINCT FROM pagamento.meio OR movimento.valor IS DISTINCT FROM NEW.valor
          OR (NEW.tipo = 'RETIFICAR_PAGAMENTO' AND movimento.caixa_id IS DISTINCT FROM pagamento.caixa_id) THEN
          RAISE EXCEPTION 'movimento não corresponde à compensação' USING ERRCODE = '23514';
        END IF;
      ELSIF NOT EXISTS (SELECT FROM public.caixas c WHERE c.id = pagamento.caixa_id AND c.fechado_em IS NOT NULL) THEN
        RAISE EXCEPTION 'retificação em caixa aberto exige movimento no caixa original' USING ERRCODE = '23514';
      END IF;
  END CASE;
  RETURN NEW;
END $$;
CREATE TRIGGER os_evento_financeiro_validar BEFORE INSERT ON public.ordens_servico_eventos_financeiros
  FOR EACH ROW EXECUTE FUNCTION public.korus_os_validar_evento_financeiro();

CREATE FUNCTION public.korus_os_conferir_evento_financeiro() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.tipo = 'EXCECAO_RETIRADA' AND NOT EXISTS (SELECT FROM public.ordens_servico os
    WHERE os.id = NEW.os_id AND os.empresa_id = NEW.empresa_id AND os.filial_id = NEW.filial_id
      AND os.situacao = 'ENCERRADA' AND os.retirada_chave = NEW.chave_idempotencia
      AND os.retirada_por = NEW.ator_usuario_id AND os.xmin::TEXT = (txid_current() % 4294967296)::TEXT) THEN
    RAISE EXCEPTION 'exceção financeira exige retirada na mesma transação' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT FROM public.eventos_auditoria a WHERE a.entidade = 'OS_EVENTO_FINANCEIRO'
    AND a.entidade_id = NEW.id AND a.acao = NEW.tipo AND a.empresa_id = NEW.empresa_id AND a.filial_id = NEW.filial_id
    AND a.ator_usuario_id = NEW.ator_usuario_id AND a.xmin::TEXT = (txid_current() % 4294967296)::TEXT) THEN
    RAISE EXCEPTION 'evento financeiro exige auditoria atômica' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER os_evento_financeiro_auditoria AFTER INSERT ON public.ordens_servico_eventos_financeiros
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.korus_os_conferir_evento_financeiro();

REVOKE ALL ON FUNCTION public.korus_os_validar_evento_financeiro(), public.korus_os_conferir_evento_financeiro() FROM PUBLIC, korus_runtime;
REVOKE ALL ON FUNCTION public.korus_os_taxa_no_instante(UUID,TIMESTAMPTZ), public.korus_os_estado_financeiro(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_os_taxa_no_instante(UUID,TIMESTAMPTZ), public.korus_os_estado_financeiro(UUID) TO korus_runtime;

ALTER TABLE public.caixa_movimentos DROP CONSTRAINT caixa_movimentos_tipo_campos_check,
  ADD CONSTRAINT caixa_movimentos_tipo_campos_check CHECK (
    (tipo IN ('FUNDO','SANGRIA') AND os_id IS NULL AND venda_id IS NULL AND meio = 'DINHEIRO' AND motivo IS NOT NULL)
    OR (tipo IN ('PAGAMENTO_OS','DEVOLUCAO_OS','RETIFICACAO_OS') AND os_id IS NOT NULL AND venda_id IS NULL AND motivo IS NULL)
    OR (tipo IN ('PAGAMENTO_VENDA','ESTORNO_VENDA') AND venda_id IS NOT NULL AND os_id IS NULL AND motivo IS NULL));

CREATE POLICY compensar_os ON public.caixa_movimentos FOR INSERT TO korus_runtime WITH CHECK (
  tipo IN ('DEVOLUCAO_OS','RETIFICACAO_OS')
  AND empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND ator_usuario_id = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
  AND current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido());

ALTER POLICY ordens_servico_propostas_insert_operacional ON public.ordens_servico_propostas WITH CHECK (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND publicada_por = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
  AND situacao = 'RASCUNHO'
  AND current_setting('app.current_perfil', true) = 'OPERACIONAL'
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido());

ALTER POLICY ordens_servico_propostas_insert ON public.ordens_servico_propostas WITH CHECK (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND publicada_por = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
  AND situacao = 'RASCUNHO'
  AND current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido());

CREATE FUNCTION public.korus_os_validar_proposta_garantia_taxa() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE os public.ordens_servico%ROWTYPE;
BEGIN
  IF session_user <> 'korus_runtime' THEN RETURN NEW; END IF;
  PERFORM public.korus_os_bloquear_para_recebimento(NEW.empresa_id, NEW.filial_id, NEW.os_id);
  SELECT * INTO STRICT os FROM public.ordens_servico WHERE id = NEW.os_id;
  NEW.criada_em := clock_timestamp();
  IF NEW.taxa_diagnostico IS NOT NULL AND (NEW.taxa_diagnostico <= 0 OR NEW.taxa_diagnostico_autorizada_previamente IS DISTINCT FROM true
    OR NEW.taxa_diagnostico IS DISTINCT FROM public.korus_os_taxa_no_instante(os.id, 'infinity'::TIMESTAMPTZ)) THEN
    RAISE EXCEPTION 'taxa exige consentimento expresso antes da avaliação' USING ERRCODE = '23514';
  END IF;
  IF os.os_origem_garantia_id IS NOT NULL AND (os.garantia_decisao IS NULL OR
    (os.garantia_decisao->>'resultado' = 'COBERTA'
      AND (NEW.valor_total <> 0 OR NEW.tipo <> 'ORCAMENTO' OR NEW.taxa_diagnostico IS NOT NULL))) THEN
    RAISE EXCEPTION 'proposta incompatível com a análise de garantia' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER os_validar_proposta_garantia_taxa BEFORE INSERT ON public.ordens_servico_propostas
  FOR EACH ROW EXECUTE FUNCTION public.korus_os_validar_proposta_garantia_taxa();

CREATE FUNCTION public.korus_os_validar_saldo_retirada() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE resumo RECORD;
BEGIN
  IF session_user <> 'korus_runtime' OR NEW.situacao <> 'ENCERRADA' OR OLD.situacao = NEW.situacao THEN RETURN NEW; END IF;
  SELECT * INTO STRICT resumo FROM public.korus_os_estado_financeiro(OLD.id);
  IF resumo.pendente_discriminacao OR (resumo.valor_devido > resumo.recebido_liquido
    AND (current_setting('app.current_perfil', true) IS DISTINCT FROM 'ADMINISTRADOR'
      OR NOT EXISTS (SELECT FROM public.ordens_servico_eventos_financeiros e
        WHERE e.os_id = OLD.id AND e.tipo = 'EXCECAO_RETIRADA' AND e.chave_idempotencia = NEW.retirada_chave
          AND e.ator_usuario_id = NEW.retirada_por AND e.xmin::TEXT = (txid_current() % 4294967296)::TEXT))) THEN
    RAISE EXCEPTION 'retirada exige quitação ou exceção administrativa auditada' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER os_validar_saldo_retirada BEFORE UPDATE OF situacao ON public.ordens_servico
  FOR EACH ROW EXECUTE FUNCTION public.korus_os_validar_saldo_retirada();

CREATE FUNCTION public.korus_os_conferir_auditoria_garantia() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE acao_esperada TEXT; ator_esperado UUID;
BEGIN
  IF session_user <> 'korus_runtime' THEN RETURN NULL; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.os_origem_garantia_id IS NULL THEN RETURN NULL; END IF;
    acao_esperada := 'REGISTRAR_RETORNO_GARANTIA_OS';
    ator_esperado := NEW.aberta_por;
  ELSE
    IF NEW.garantia_decisao IS NOT DISTINCT FROM OLD.garantia_decisao THEN RETURN NULL; END IF;
    acao_esperada := 'DECIDIR_COBERTURA_GARANTIA_OS';
    ator_esperado := (NEW.garantia_decisao->>'decididaPor')::UUID;
  END IF;
  IF NOT EXISTS (SELECT FROM public.eventos_auditoria a
    WHERE a.entidade = 'OS_GARANTIA' AND a.entidade_id = NEW.id AND a.acao = acao_esperada
      AND a.empresa_id = NEW.empresa_id AND a.filial_id = NEW.filial_id AND a.ator_usuario_id = ator_esperado
      AND a.xmin::TEXT = (txid_current() % 4294967296)::TEXT) THEN
    RAISE EXCEPTION 'garantia exige auditoria atômica' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER os_conferir_auditoria_garantia AFTER INSERT OR UPDATE ON public.ordens_servico
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.korus_os_conferir_auditoria_garantia();

REVOKE ALL ON FUNCTION public.korus_os_validar_proposta_garantia_taxa(), public.korus_os_validar_saldo_retirada(),
  public.korus_os_conferir_auditoria_garantia() FROM PUBLIC, korus_runtime;

-- Verificações de recibo, venda e fechamento com o saldo líquido da OS.
CREATE OR REPLACE FUNCTION public.korus_os_snapshot_proposta(proposta_uuid UUID) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object(
    'numeroVersao', p.numero_versao, 'tipo', p.tipo, 'diagnostico', p.diagnostico,
    'taxaDiagnostico', CASE WHEN p.taxa_diagnostico IS NULL THEN NULL ELSE jsonb_build_object('valor', p.taxa_diagnostico::TEXT, 'autorizadaPreviamente', p.taxa_diagnostico_autorizada_previamente) END, 'valorTotal', p.valor_total::TEXT,
    'condicoes', p.condicoes, 'condicoesGarantia', p.condicoes_garantia,
    'itens', COALESCE((SELECT jsonb_agg(jsonb_build_object('descricao', i.descricao,
      'quantidade', i.quantidade, 'valorUnitario', i.valor_unitario::TEXT)
      ORDER BY i.sequencia) FROM public.ordens_servico_proposta_itens i
      WHERE i.proposta_id = p.id), '[]'::JSONB))
  || CASE WHEN p.terceirizacoes IS NULL THEN '{}'::JSONB
     ELSE jsonb_build_object('terceirizacoes', p.terceirizacoes) END
  FROM public.ordens_servico_propostas p WHERE p.id = proposta_uuid;
$$;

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
    IF p.numero_versao <> versao_esperada OR (p.taxa_diagnostico IS NOT NULL
       AND (p.taxa_diagnostico_autorizada_previamente IS DISTINCT FROM true OR NOT EXISTS (
         SELECT FROM public.ordens_servico_eventos_financeiros e WHERE e.os_id = p.os_id
           AND e.tipo = 'CONSENTIR_DIAGNOSTICO' AND e.valor >= p.taxa_diagnostico
           AND date_trunc('milliseconds', e.ocorrido_em) <= p.criada_em))) THEN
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

CREATE OR REPLACE FUNCTION public.korus_os_validar_preco_pago() RETURNS TRIGGER
 LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM 1 FROM public.ordens_servico WHERE id = NEW.os_id FOR UPDATE;
  IF NEW.valor_total < (SELECT recebido_liquido FROM public.korus_os_estado_financeiro(NEW.os_id)) THEN
    RAISE EXCEPTION 'Nova proposta inferior ao total pago.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.korus_caixa_validar_movimento()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_tipo_chave public.caixa_comando_tipo;
    v_saldo_dinheiro NUMERIC(30, 2);
    v_total NUMERIC;
    v_pago NUMERIC;
BEGIN
    IF NEW.empresa_id IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
       OR NEW.filial_id IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id', true), '')::UUID
       OR NEW.ator_usuario_id IS DISTINCT FROM NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
       OR NOT (current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
         OR (current_setting('app.current_perfil', true) = 'OPERACIONAL' AND NEW.tipo IN ('PAGAMENTO_OS','PAGAMENTO_VENDA')))
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
        RAISE EXCEPTION 'Contexto não autorizado para movimento de caixa.'
            USING ERRCODE = '42501';
    END IF;
    IF NEW.tipo IN ('PAGAMENTO_OS','DEVOLUCAO_OS','RETIFICACAO_OS') THEN
        -- Ordem única: chave (no comando), OS, caixa; serializa o teto entre caixas.
        PERFORM public.korus_os_bloquear_para_recebimento(NEW.empresa_id,NEW.filial_id,NEW.os_id);
    END IF;
    IF NEW.tipo = 'PAGAMENTO_OS' THEN
        SELECT f.valor_devido, f.recebido_liquido INTO v_total, v_pago
        FROM public.korus_os_estado_financeiro(NEW.os_id) f
        JOIN public.ordens_servico os ON os.id = NEW.os_id
        WHERE NOT f.pendente_discriminacao
          AND os.situacao IN ('AUTORIZADA','EM_EXECUCAO','EM_TERCEIRO','PRONTA_PARA_RETIRADA',
            'RECUSADA_AGUARDANDO_RETIRADA','ENCERRADA');
        IF v_total IS NULL OR v_pago + NEW.valor > v_total THEN
          RAISE EXCEPTION 'Pagamento excede saldo autorizado.' USING ERRCODE = '23514';
        END IF;
    END IF;
    PERFORM public.korus_caixa_bloquear_aberto(
        NEW.empresa_id,
        NEW.filial_id,
        NEW.caixa_id
    );
    -- O momento representa o recebimento após adquirir os locks, não o início da espera.
    IF NEW.tipo IN ('PAGAMENTO_OS','PAGAMENTO_VENDA','ESTORNO_VENDA','DEVOLUCAO_OS','RETIFICACAO_OS') THEN NEW.ocorrido_em := clock_timestamp(); END IF;
    SELECT tipo INTO v_tipo_chave
    FROM public.chaves_caixa
    WHERE empresa_id = NEW.empresa_id
      AND chave_idempotencia = NEW.chave_idempotencia
      AND filial_id = NEW.filial_id
      AND caixa_id = NEW.caixa_id
      AND ator_usuario_id = NEW.ator_usuario_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Chave de idempotência não corresponde ao movimento.'
            USING ERRCODE = '23514';
    END IF;
    IF NEW.tipo = 'PAGAMENTO_OS' THEN
        IF v_tipo_chave <> 'PAGAMENTO_OS' THEN
          RAISE EXCEPTION 'Comando incompatível com pagamento.' USING ERRCODE = '23514';
        END IF;
    ELSIF NEW.tipo IN ('PAGAMENTO_VENDA','ESTORNO_VENDA','DEVOLUCAO_OS','RETIFICACAO_OS') AND v_tipo_chave::text <> NEW.tipo::text THEN
        RAISE EXCEPTION 'Comando incompatível com venda.' USING ERRCODE = '23514';
    ELSIF NEW.tipo = 'FUNDO' AND v_tipo_chave NOT IN ('ABRIR', 'FUNDO') THEN
        RAISE EXCEPTION 'Comando de idempotência incompatível com fundo.'
            USING ERRCODE = '23514';
    ELSIF NEW.tipo = 'SANGRIA' AND v_tipo_chave <> 'SANGRIA' THEN
        RAISE EXCEPTION 'Comando de idempotência incompatível com sangria.'
            USING ERRCODE = '23514';
    END IF;
    IF NEW.tipo IN ('FUNDO','SANGRIA') AND (NEW.motivo IS NULL OR char_length(btrim(NEW.motivo)) = 0) THEN
        RAISE EXCEPTION 'Fundo e sangria exigem motivo.'
            USING ERRCODE = '23514';
    END IF;
    IF NEW.tipo IN ('SANGRIA','ESTORNO_VENDA','DEVOLUCAO_OS','RETIFICACAO_OS') AND NEW.meio='DINHEIRO' THEN
        SELECT COALESCE(SUM(
            CASE
                WHEN tipo IN ('FUNDO', 'PAGAMENTO_OS', 'PAGAMENTO_VENDA') AND meio = 'DINHEIRO' THEN valor
                WHEN tipo IN ('SANGRIA','ESTORNO_VENDA','DEVOLUCAO_OS','RETIFICACAO_OS') AND meio = 'DINHEIRO' THEN -valor
                ELSE 0
            END
        ), 0)
        INTO v_saldo_dinheiro
        FROM public.caixa_movimentos
        WHERE empresa_id = NEW.empresa_id
          AND filial_id = NEW.filial_id
          AND caixa_id = NEW.caixa_id;
        IF NEW.valor > v_saldo_dinheiro THEN
            RAISE EXCEPTION 'Saldo em dinheiro insuficiente para sangria.'
                USING ERRCODE = 'PCA02';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.korus_caixa_verificar_commit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_caixa_id UUID;
    v_empresa_id UUID;
    v_filial_id UUID;
    v_movimento_id UUID;
    v_fechamento_id UUID;
    v_usuario_id UUID;
    v_tipo public.caixa_comando_tipo;
    v_acao TEXT;
    v_entidade TEXT;
    v_entidade_id UUID;
    v_count INTEGER;
    v_meio public.caixa_meio_pagamento;
    v_esperado NUMERIC(30, 2);
    v_countado NUMERIC(11, 2);
    v_dinheiro NUMERIC(30, 2);
    v_resultado JSONB;
BEGIN
    IF TG_TABLE_NAME IN ('chaves_caixa', 'caixa_movimentos') THEN
        IF NEW.tipo::TEXT IN ('DEVOLUCAO_OS','RETIFICACAO_OS') THEN
            IF NOT EXISTS (
              SELECT FROM public.chaves_caixa c
              JOIN public.caixa_movimentos m USING (empresa_id, chave_idempotencia)
              JOIN public.ordens_servico_eventos_financeiros e ON e.movimento_id = m.id
              WHERE c.empresa_id = NEW.empresa_id AND c.chave_idempotencia = NEW.chave_idempotencia
                AND c.tipo::TEXT = m.tipo::TEXT AND c.caixa_id = m.caixa_id AND c.filial_id = m.filial_id
                AND c.ator_usuario_id = m.ator_usuario_id
                AND c.resultado = jsonb_build_object('eventoId', e.id, 'movimentoId', m.id, 'osId', e.os_id)
            ) THEN RAISE EXCEPTION 'compensação de OS sem evento ou resultado' USING ERRCODE = '23514'; END IF;
            RETURN NULL;
        END IF;
        IF NEW.tipo::TEXT = 'ESTORNO_VENDA' THEN
            IF NOT EXISTS (
              SELECT FROM public.chaves_caixa c JOIN public.caixa_movimentos m USING(empresa_id,chave_idempotencia)
              JOIN public.estornos_venda e ON e.movimento_id=m.id
              JOIN public.operacoes_pos_venda o ON o.id=e.operacao_id
              JOIN public.chaves_vendas v ON v.venda_id=o.venda_id AND v.versao=o.versao
              WHERE c.empresa_id=NEW.empresa_id AND c.chave_idempotencia=NEW.chave_idempotencia
                AND c.tipo='ESTORNO_VENDA' AND m.tipo='ESTORNO_VENDA' AND c.hash_conteudo=v.hash_conteudo
                AND m.ator_usuario_id=o.ator_usuario_id AND e.caixa_id=o.caixa_id
                AND c.resultado=jsonb_build_object('pagamentoId',e.pagamento_id,'movimentoId',m.id,
                  'vendaId',o.venda_id,'operacaoId',o.id)
            ) THEN RAISE EXCEPTION 'Estorno sem operação ou recibo' USING ERRCODE='23514'; END IF;
            RETURN NULL;
        END IF;
        IF NEW.tipo::TEXT = 'PAGAMENTO_VENDA' THEN
            IF NOT EXISTS (
              SELECT FROM public.chaves_caixa c JOIN public.caixa_movimentos m USING(empresa_id,chave_idempotencia)
              JOIN public.pagamentos_venda p ON p.movimento_id=m.id
              JOIN public.vendas v ON v.id=p.venda_id
              WHERE c.empresa_id=NEW.empresa_id AND c.chave_idempotencia=NEW.chave_idempotencia
                AND v.estado='CONCLUIDA' AND m.ator_usuario_id=v.concluida_por
                AND c.resultado=jsonb_build_object('pagamentoId',p.id,'movimentoId',m.id,'vendaId',v.id)
            ) THEN RAISE EXCEPTION 'Pagamento sem venda ou recibo' USING ERRCODE='23514'; END IF;
            RETURN NULL;
        END IF;
        IF NEW.tipo::TEXT = 'PAGAMENTO_OS' THEN
            PERFORM public.korus_os_verificar_pagamento_commit(NEW.empresa_id, NEW.chave_idempotencia);
            RETURN NULL;
        END IF;
    END IF;
    IF TG_TABLE_NAME = 'chaves_caixa' THEN
        SELECT resultado INTO STRICT v_resultado
        FROM public.chaves_caixa
        WHERE empresa_id = NEW.empresa_id
          AND chave_idempotencia = NEW.chave_idempotencia;
        IF v_resultado IS NULL THEN
            RAISE EXCEPTION 'Comando de caixa sem resultado idempotente.'
                USING ERRCODE = '23514';
        END IF;
        IF NEW.tipo = 'ABRIR' THEN
            SELECT COUNT(*) INTO v_count
            FROM public.caixas c
            WHERE c.id = NEW.caixa_id
              AND c.empresa_id = NEW.empresa_id
              AND c.filial_id = NEW.filial_id
              AND c.aberta_por = NEW.ator_usuario_id;
        ELSIF NEW.tipo IN ('FUNDO', 'SANGRIA') THEN
            SELECT COUNT(*) INTO v_count
            FROM public.caixa_movimentos m
            WHERE m.empresa_id = NEW.empresa_id
              AND m.filial_id = NEW.filial_id
              AND m.caixa_id = NEW.caixa_id
              AND m.chave_idempotencia = NEW.chave_idempotencia
              AND m.ator_usuario_id = NEW.ator_usuario_id
              AND (
                  (NEW.tipo = 'FUNDO' AND m.tipo = 'FUNDO')
                  OR (NEW.tipo = 'SANGRIA' AND m.tipo = 'SANGRIA')
              );
        ELSE
            SELECT COUNT(*) INTO v_count
            FROM public.caixa_fechamentos f
            WHERE f.empresa_id = NEW.empresa_id
              AND f.filial_id = NEW.filial_id
              AND f.caixa_id = NEW.caixa_id
              AND f.chave_idempotencia = NEW.chave_idempotencia
              AND f.fechado_por = NEW.ator_usuario_id;
        END IF;
        IF v_count <> 1 THEN
            RAISE EXCEPTION 'Chave idempotente sem resultado de comando correspondente.'
                USING ERRCODE = '23514';
        END IF;
        RETURN NULL;
    ELSIF TG_TABLE_NAME = 'caixas' THEN
        v_caixa_id := NEW.id;
        v_empresa_id := NEW.empresa_id;
        v_filial_id := NEW.filial_id;
        v_usuario_id := NEW.aberta_por;
        IF NEW.fundo_inicial > 0 THEN
            SELECT COUNT(*) INTO v_count
            FROM public.caixa_movimentos m
            JOIN public.chaves_caixa c
              ON c.empresa_id = m.empresa_id
             AND c.chave_idempotencia = m.chave_idempotencia
            WHERE m.caixa_id = NEW.id
              AND m.empresa_id = NEW.empresa_id
              AND m.filial_id = NEW.filial_id
              AND m.tipo = 'FUNDO'
              AND m.valor = NEW.fundo_inicial
              AND c.tipo = 'ABRIR';
            IF v_count <> 1 THEN
                RAISE EXCEPTION 'Fundo inicial não foi registrado integralmente.'
                    USING ERRCODE = '23514';
            END IF;
        ELSIF EXISTS (
            SELECT 1 FROM public.caixa_movimentos m
            JOIN public.chaves_caixa c
              ON c.empresa_id = m.empresa_id
             AND c.chave_idempotencia = m.chave_idempotencia
            WHERE m.caixa_id = NEW.id AND c.tipo = 'ABRIR'
        ) THEN
            RAISE EXCEPTION 'Abertura sem fundo inicial não aceita movimento de abertura.'
                USING ERRCODE = '23514';
        END IF;
        v_acao := 'ABRIR_CAIXA';
        v_entidade := 'CAIXA';
        v_entidade_id := v_caixa_id;
    ELSIF TG_TABLE_NAME = 'caixa_movimentos' THEN
        v_movimento_id := NEW.id;
        v_empresa_id := NEW.empresa_id;
        v_filial_id := NEW.filial_id;
        v_usuario_id := NEW.ator_usuario_id;
        IF NEW.tipo = 'FUNDO' THEN
            v_acao := 'REGISTRAR_FUNDO_CAIXA';
        ELSIF NEW.tipo = 'SANGRIA' THEN
            v_acao := 'REGISTRAR_SANGRIA_CAIXA';
        ELSE
            RAISE EXCEPTION 'Pagamento de OS não habilitado na S04-11.'
                USING ERRCODE = '0A000';
        END IF;
        v_entidade := 'CAIXA_MOVIMENTO';
        v_entidade_id := v_movimento_id;
    ELSIF TG_TABLE_NAME = 'caixa_fechamentos' THEN
        v_fechamento_id := NEW.id;
        v_caixa_id := NEW.caixa_id;
        v_empresa_id := NEW.empresa_id;
        v_filial_id := NEW.filial_id;
        v_usuario_id := NEW.fechado_por;
        SELECT COUNT(*) INTO v_count
        FROM public.caixa_fechamento_contagens c
        WHERE c.fechamento_id = NEW.id
          AND c.empresa_id = NEW.empresa_id
          AND c.filial_id = NEW.filial_id
          AND c.caixa_id = NEW.caixa_id;
        IF v_count <> 4 THEN
            RAISE EXCEPTION 'Fechamento exige as quatro contagens.'
                USING ERRCODE = '23514';
        END IF;
        FOR v_meio IN SELECT unnest(enum_range(NULL::public.caixa_meio_pagamento)) LOOP
            SELECT COALESCE(SUM(
                CASE
                    WHEN m.tipo IN ('FUNDO', 'PAGAMENTO_OS', 'PAGAMENTO_VENDA') THEN m.valor
                    WHEN m.tipo IN ('SANGRIA','ESTORNO_VENDA','DEVOLUCAO_OS','RETIFICACAO_OS') THEN -m.valor
                    ELSE 0
                END
            ), 0)
            INTO v_esperado
            FROM public.caixa_movimentos m
            WHERE m.empresa_id = NEW.empresa_id
              AND m.filial_id = NEW.filial_id
              AND m.caixa_id = NEW.caixa_id
              AND m.meio = v_meio;
            SELECT contado, esperado INTO v_countado, v_dinheiro
            FROM public.caixa_fechamento_contagens c
            WHERE c.fechamento_id = NEW.id AND c.meio = v_meio;
            IF v_dinheiro IS DISTINCT FROM v_esperado THEN
                RAISE EXCEPTION 'Total esperado da contagem não corresponde ao ledger.'
                    USING ERRCODE = '23514';
            END IF;
        END LOOP;
        v_acao := 'FECHAR_CAIXA';
        v_entidade := 'CAIXA';
        v_entidade_id := v_caixa_id;
    ELSE
        RAISE EXCEPTION 'Tabela sem verificação transacional de caixa.'
            USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.eventos_auditoria a
        WHERE a.empresa_id = v_empresa_id
          AND a.filial_id = v_filial_id
          AND a.ator_tipo = 'USUARIO'
          AND a.ator_usuario_id = v_usuario_id
          AND a.acao = v_acao
          AND a.entidade = v_entidade
          AND a.entidade_id = v_entidade_id
          AND a.escopo = 'OPERACIONAL'
          AND a.resultado = 'SUCESSO'
    ) THEN
        RAISE EXCEPTION 'Mutação de caixa exige auditoria na mesma transação.'
            USING ERRCODE = '23514';
    END IF;

    IF TG_TABLE_NAME = 'caixas' THEN
        SELECT COUNT(*) INTO v_count
        FROM public.chaves_caixa c
        WHERE c.empresa_id = v_empresa_id
          AND c.filial_id = v_filial_id
          AND c.caixa_id = v_caixa_id
          AND c.tipo = 'ABRIR'
          AND c.ator_usuario_id = v_usuario_id;
        IF v_count <> 1 THEN
            RAISE EXCEPTION 'Abertura exige chave idempotente correspondente.'
                USING ERRCODE = '23514';
        END IF;
    ELSIF TG_TABLE_NAME = 'caixa_movimentos' THEN
        SELECT COUNT(*) INTO v_count
        FROM public.chaves_caixa c
        WHERE c.empresa_id = v_empresa_id
          AND c.filial_id = v_filial_id
          AND c.chave_idempotencia = NEW.chave_idempotencia
          AND c.caixa_id = NEW.caixa_id
          AND c.ator_usuario_id = v_usuario_id
          AND (
              (NEW.tipo = 'FUNDO' AND c.tipo IN ('ABRIR', 'FUNDO'))
              OR (NEW.tipo = 'SANGRIA' AND c.tipo = 'SANGRIA')
          );
        IF v_count <> 1 THEN
            RAISE EXCEPTION 'Movimento exige chave idempotente correspondente.'
                USING ERRCODE = '23514';
        END IF;
    ELSIF TG_TABLE_NAME = 'caixa_fechamentos' THEN
        SELECT COUNT(*) INTO v_count
        FROM public.chaves_caixa c
        WHERE c.empresa_id = v_empresa_id
          AND c.filial_id = v_filial_id
          AND c.chave_idempotencia = NEW.chave_idempotencia
          AND c.caixa_id = v_caixa_id
          AND c.tipo = 'FECHAR'
          AND c.ator_usuario_id = v_usuario_id;
        IF v_count <> 1 THEN
            RAISE EXCEPTION 'Fechamento exige chave idempotente correspondente.'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.korus_os_verificar_pagamento_commit(p_empresa UUID, p_chave UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  m public.caixa_movimentos%ROWTYPE;
  c public.chaves_caixa%ROWTYPE;
  p public.ordens_servico_propostas%ROWTYPE;
  v_pago NUMERIC;
  v_total NUMERIC;
  v_resultado JSONB;
BEGIN
  SELECT * INTO c FROM public.chaves_caixa WHERE empresa_id = p_empresa AND chave_idempotencia = p_chave;
  SELECT * INTO m FROM public.caixa_movimentos WHERE empresa_id = p_empresa AND chave_idempotencia = p_chave;
  SELECT * INTO p FROM public.ordens_servico_propostas
    WHERE id = NULLIF(c.resultado #>> '{pagamento,propostaId}','')::UUID;
  SELECT round(f.recebido_liquido,2), round(f.valor_devido,2) INTO v_pago, v_total
    FROM public.korus_os_estado_financeiro(m.os_id) f WHERE NOT f.pendente_discriminacao
      AND f.proposta_id = p.id;
  v_resultado := jsonb_build_object('pagamento',jsonb_build_object(
    'id',m.id,'osId',m.os_id,'caixaId',m.caixa_id,'valor',m.valor::TEXT,'meio',m.meio,
    'atorUsuarioId',m.ator_usuario_id,'ocorridoEm',c.resultado #>> '{pagamento,ocorridoEm}',
    'propostaId',p.id,'numeroVersao',p.numero_versao),
    'valorTotal',v_total::TEXT,'totalPago',v_pago::TEXT,'saldoRestante',(v_total-v_pago)::TEXT);
  IF m.id IS NULL OR c.tipo IS DISTINCT FROM 'PAGAMENTO_OS' OR m.tipo IS DISTINCT FROM 'PAGAMENTO_OS'
     OR p.os_id IS DISTINCT FROM m.os_id OR p.empresa_id IS DISTINCT FROM m.empresa_id
     OR p.filial_id IS DISTINCT FROM m.filial_id OR p.situacao NOT IN ('AUTORIZADA','RECUSADA') OR v_total IS NULL
     OR c.caixa_id IS DISTINCT FROM m.caixa_id OR c.filial_id IS DISTINCT FROM m.filial_id
     OR c.ator_usuario_id IS DISTINCT FROM m.ator_usuario_id
     OR NOT EXISTS (SELECT 1 FROM public.caixa_movimentos WHERE id = m.id AND xmin::TEXT = pg_current_xact_id()::TEXT)
     OR NOT EXISTS (SELECT 1 FROM public.chaves_caixa WHERE empresa_id = p_empresa AND chave_idempotencia = p_chave AND xmin::TEXT = pg_current_xact_id()::TEXT)
     OR c.resultado IS DISTINCT FROM v_resultado
     OR (c.resultado #>> '{pagamento,ocorridoEm}')::TIMESTAMPTZ IS DISTINCT FROM m.ocorrido_em
     OR v_pago > v_total THEN
    RAISE EXCEPTION 'Pagamento, saldo e comando inconsistentes.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.eventos_auditoria a
    WHERE a.empresa_id = m.empresa_id AND a.filial_id = m.filial_id
      AND a.entidade = 'CAIXA_MOVIMENTO' AND a.entidade_id = m.id AND a.acao = 'RECEBER_PAGAMENTO_OS'
      AND a.ator_tipo = 'USUARIO' AND a.ator_usuario_id = m.ator_usuario_id
      AND a.escopo = 'OPERACIONAL' AND a.resultado = 'SUCESSO'
      AND a.antes = jsonb_build_object('totalPago',(v_pago-m.valor)::TEXT)
      AND a.depois = v_resultado AND a.xmin::TEXT = pg_current_xact_id()::TEXT) THEN
    RAISE EXCEPTION 'Pagamento exige auditoria atômica.' USING ERRCODE = '23514';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.korus_os_consultar_link(p_hash CHAR(64)) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE l public.ordens_servico_links_decisao%ROWTYPE;
  p public.ordens_servico_propostas%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.ordens_servico_links_decisao WHERE token_hash = p_hash;
  IF l.id IS NULL OR l.revogado_em IS NOT NULL OR l.consumido_em IS NOT NULL
     OR l.expira_em <= clock_timestamp()
     OR NOT EXISTS (SELECT 1 FROM public.filiais f JOIN public.empresas e
       ON e.id = f.empresa_id WHERE f.id = l.filial_id
         AND f.empresa_id = l.empresa_id AND f.ativa AND e.status = 'ATIVA')
    THEN RETURN NULL; END IF;
  SELECT * INTO p FROM public.ordens_servico_propostas WHERE id = l.proposta_id;
  IF p.id IS NULL OR p.numero_versao <> l.numero_versao OR p.situacao <> 'AGUARDANDO_DECISAO'
     OR NOT EXISTS (SELECT 1 FROM public.ordens_servico os WHERE os.id = l.os_id
       AND os.situacao = 'AGUARDANDO_DECISAO'
       AND p.numero_versao = (SELECT max(numero_versao)
         FROM public.ordens_servico_propostas WHERE os_id = os.id)) THEN
    RETURN NULL;
  END IF;
  PERFORM set_config('app.current_empresa_id', l.empresa_id::TEXT, true);
  PERFORM set_config('app.current_filial_id', l.filial_id::TEXT, true);
  RETURN jsonb_build_object('propostaId',p.id,'numeroVersao',p.numero_versao,
    'tipo',p.tipo,'diagnostico',p.diagnostico,'itens',
      public.korus_os_snapshot_proposta(p.id)->'itens',
    'valorTotal',p.valor_total::TEXT,'condicoes',p.condicoes,
    'terceirizacoes',COALESCE(p.terceirizacoes,'[]'::JSONB),
    'condicoesGarantia',p.condicoes_garantia,'expiraEm',l.expira_em)
    || CASE WHEN p.taxa_diagnostico IS NOT NULL
        THEN jsonb_build_object('taxaDiagnostico',p.taxa_diagnostico::TEXT) ELSE '{}'::JSONB END;
END $$;
