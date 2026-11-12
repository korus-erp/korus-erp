BEGIN;

-- A migração não tenta corrigir agregados históricos. O lock torna o preflight
-- estável enquanto as funções e políticas são substituídas.
LOCK TABLE public.ordens_servico, public.ordens_servico_propostas,
  public.ordens_servico_proposta_itens, public.ordens_servico_recibo_eventos,
  public.eventos_auditoria IN SHARE ROW EXCLUSIVE MODE;
DO $$ DECLARE os_uuid UUID; BEGIN
  FOR os_uuid IN SELECT id FROM public.ordens_servico LOOP
    PERFORM public.korus_os_conferir_agregado(os_uuid);
  END LOOP;
END $$;

ALTER TABLE public.ordens_servico_recibo_eventos ALTER COLUMN gerado_por DROP NOT NULL;
ALTER TABLE public.ordens_servico_propostas
  ADD CONSTRAINT os_proposta_id_escopo_versao_key
  UNIQUE (id, empresa_id, filial_id, os_id, numero_versao);

CREATE TABLE public.ordens_servico_links_decisao (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id UUID NOT NULL,
  filial_id UUID NOT NULL,
  os_id UUID NOT NULL,
  proposta_id UUID NOT NULL,
  numero_versao INTEGER NOT NULL CHECK (numero_versao > 0),
  token_hash CHAR(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  chave_idempotencia UUID NOT NULL,
  emitido_por UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE RESTRICT,
  emitido_em TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
  expira_em TIMESTAMPTZ(3) NOT NULL,
  revogado_em TIMESTAMPTZ(3),
  consumido_em TIMESTAMPTZ(3),
  chave_revogacao UUID,
  revogada_por_versao INTEGER,
  CONSTRAINT os_links_prazo CHECK (expira_em = emitido_em + interval '48 hours'),
  CONSTRAINT os_links_substituicao CHECK (revogada_por_versao IS NULL OR
    (revogada_por_versao = numero_versao + 1 AND revogado_em IS NOT NULL
      AND consumido_em IS NULL AND chave_revogacao IS NULL)),
  CONSTRAINT os_links_escopo_fkey FOREIGN KEY
    (proposta_id, empresa_id, filial_id, os_id, numero_versao)
    REFERENCES public.ordens_servico_propostas
    (id, empresa_id, filial_id, os_id, numero_versao)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT os_links_empresa_chave_key UNIQUE (empresa_id, chave_idempotencia),
  CONSTRAINT os_links_empresa_revogacao_key UNIQUE (empresa_id, chave_revogacao)
);
CREATE INDEX os_links_escopo_idx ON public.ordens_servico_links_decisao
  (empresa_id, filial_id, os_id, proposta_id, expira_em);

CREATE TABLE public.ordens_servico_decisoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id UUID NOT NULL,
  filial_id UUID NOT NULL,
  os_id UUID NOT NULL,
  proposta_id UUID NOT NULL UNIQUE,
  numero_versao INTEGER NOT NULL CHECK (numero_versao > 0),
  tipo TEXT NOT NULL CHECK (tipo IN ('AUTORIZADA', 'RECUSADA')),
  origem TEXT NOT NULL CHECK (origem IN ('PRESENCIAL', 'LINK')),
  cliente_identificacao TEXT CHECK (cliente_identificacao IS NULL OR
    (char_length(cliente_identificacao) BETWEEN 1 AND 200 AND btrim(cliente_identificacao) <> '')),
  referencia_manifestacao TEXT CHECK (referencia_manifestacao IS NULL OR
    (char_length(referencia_manifestacao) BETWEEN 1 AND 1000 AND btrim(referencia_manifestacao) <> '')),
  usuario_id UUID REFERENCES public.usuarios(id) ON DELETE RESTRICT,
  link_id UUID UNIQUE REFERENCES public.ordens_servico_links_decisao(id) ON DELETE RESTRICT,
  chave_idempotencia UUID NOT NULL,
  decidida_em TIMESTAMPTZ(3) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT os_decisoes_origem_check CHECK (
    (origem = 'PRESENCIAL' AND usuario_id IS NOT NULL AND link_id IS NULL
      AND cliente_identificacao IS NOT NULL AND referencia_manifestacao IS NOT NULL)
    OR (origem = 'LINK' AND usuario_id IS NULL AND link_id IS NOT NULL
      AND cliente_identificacao IS NULL AND referencia_manifestacao IS NULL)),
  CONSTRAINT os_decisoes_escopo_fkey FOREIGN KEY
    (proposta_id, empresa_id, filial_id, os_id, numero_versao)
    REFERENCES public.ordens_servico_propostas
    (id, empresa_id, filial_id, os_id, numero_versao)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT os_decisoes_empresa_chave_key UNIQUE (empresa_id, chave_idempotencia)
);
CREATE INDEX os_decisoes_escopo_idx ON public.ordens_servico_decisoes
  (empresa_id, filial_id, os_id, proposta_id);

ALTER TABLE public.ordens_servico_links_decisao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_links_decisao FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_decisoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_decisoes FORCE ROW LEVEL SECURITY;
CREATE POLICY os_links_migrator ON public.ordens_servico_links_decisao
  TO korus_migrator USING (true) WITH CHECK (true);
CREATE POLICY os_decisoes_migrator ON public.ordens_servico_decisoes
  TO korus_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON public.ordens_servico_links_decisao, public.ordens_servico_decisoes
  FROM PUBLIC, korus_runtime;

-- A substituição é a única atualização de proposta publicada permitida ao
-- runtime. O validador de commit exige nova versão, recibo e auditoria.
CREATE POLICY os_proposta_substituir ON public.ordens_servico_propostas
  FOR UPDATE TO korus_runtime
  USING (
    empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
    AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
    AND situacao IN ('AGUARDANDO_DECISAO', 'AUTORIZADA')
    AND current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
    AND current_setting('app.current_access', true) = 'READ_WRITE'
    AND public.korus_authorization_contexto_atual_valido())
  WITH CHECK (
    empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
    AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
    AND situacao = 'SUBSTITUIDA'
    AND current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
    AND current_setting('app.current_access', true) = 'READ_WRITE'
    AND public.korus_authorization_contexto_atual_valido());

-- Políticas UPDATE permissivas combinam USING e WITH CHECK por OR. O trigger
-- impõe a transição completa, independentemente dessa composição.
CREATE FUNCTION public.korus_os_limitar_situacao_proposta_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
  IF current_user = 'korus_runtime' AND NOT (
    (OLD.situacao = 'RASCUNHO' AND NEW.situacao = 'AGUARDANDO_DECISAO')
    OR (OLD.situacao IN ('AGUARDANDO_DECISAO','AUTORIZADA')
      AND NEW.situacao = 'SUBSTITUIDA')
  ) THEN
    RAISE EXCEPTION 'transição de proposta indisponível ao runtime'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_limitar_situacao_proposta_runtime()
  FROM PUBLIC, korus_runtime;
CREATE TRIGGER os_proposta_runtime_situacao
  BEFORE UPDATE OF situacao ON public.ordens_servico_propostas
  FOR EACH ROW EXECUTE FUNCTION public.korus_os_limitar_situacao_proposta_runtime();

-- Ao expirar ou ser substituído, o token deixa de autorizar sem depender de job.
-- O carimbo explicita revogação nos demais casos.
CREATE FUNCTION public.korus_os_invalidar_links() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_TABLE_NAME = 'ordens_servico_propostas' THEN
    IF NEW.situacao = 'SUBSTITUIDA' AND OLD.situacao <> 'SUBSTITUIDA' THEN
      UPDATE public.ordens_servico_links_decisao
         SET revogado_em = clock_timestamp(),
             revogada_por_versao = NEW.numero_versao + 1
       WHERE proposta_id = NEW.id AND revogado_em IS NULL AND consumido_em IS NULL;
    END IF;
  ELSIF TG_TABLE_NAME = 'ordens_servico' THEN
    IF NEW.situacao = 'ENCERRADA' AND OLD.situacao <> 'ENCERRADA' THEN
      UPDATE public.ordens_servico_links_decisao
         SET revogado_em = clock_timestamp()
       WHERE os_id = NEW.id AND revogado_em IS NULL AND consumido_em IS NULL;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_invalidar_links() FROM PUBLIC, korus_runtime;
CREATE TRIGGER os_links_substituicao AFTER UPDATE OF situacao ON public.ordens_servico_propostas
  FOR EACH ROW EXECUTE FUNCTION public.korus_os_invalidar_links();
CREATE TRIGGER os_links_encerramento AFTER UPDATE OF situacao ON public.ordens_servico
  FOR EACH ROW EXECUTE FUNCTION public.korus_os_invalidar_links();

CREATE FUNCTION public.korus_os_links_revogados_publicacao(p_os UUID, p_versao INTEGER)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_os public.ordens_servico%ROWTYPE;
BEGIN
  SELECT * INTO v_os FROM public.ordens_servico WHERE id = p_os;
  IF v_os.id IS NULL OR v_os.empresa_id IS DISTINCT FROM
      NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
    OR v_os.filial_id IS DISTINCT FROM
      NULLIF(current_setting('app.current_filial_id', true), '')::UUID
    OR current_setting('app.current_access', true) IS DISTINCT FROM 'READ_WRITE'
    OR NOT public.korus_authorization_contexto_atual_valido() THEN
    RAISE EXCEPTION 'OS indisponível' USING ERRCODE = '23514';
  END IF;
  RETURN COALESCE((SELECT jsonb_agg(l.id ORDER BY l.id)
    FROM public.ordens_servico_links_decisao l
    WHERE l.os_id = p_os AND l.numero_versao = p_versao - 1
      AND l.revogada_por_versao = p_versao), '[]'::JSONB);
END $$;
REVOKE ALL ON FUNCTION public.korus_os_links_revogados_publicacao(UUID,INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_os_links_revogados_publicacao(UUID,INTEGER)
  TO korus_runtime;

CREATE FUNCTION public.korus_os_snapshot_proposta(proposta_uuid UUID) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object(
    'numeroVersao', p.numero_versao, 'tipo', p.tipo, 'diagnostico', p.diagnostico,
    'taxaDiagnostico', NULL, 'valorTotal', p.valor_total::TEXT,
    'condicoes', p.condicoes, 'condicoesGarantia', p.condicoes_garantia,
    'itens', COALESCE((SELECT jsonb_agg(jsonb_build_object('descricao', i.descricao,
      'quantidade', i.quantidade, 'valorUnitario', i.valor_unitario::TEXT)
      ORDER BY i.sequencia) FROM public.ordens_servico_proposta_itens i
      WHERE i.proposta_id = p.id), '[]'::JSONB))
  FROM public.ordens_servico_propostas p WHERE p.id = proposta_uuid;
$$;
REVOKE ALL ON FUNCTION public.korus_os_snapshot_proposta(UUID) FROM PUBLIC, korus_runtime;

-- Mantém a conferência integral da recepção e de v1, estendendo-a a uma
-- sequência contígua de publicações e decisões. Auditoria de links usa entidade
-- própria e não altera a contagem de recibos da OS.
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
  IF (SELECT count(*) FROM public.ordens_servico_custodia_eventos WHERE os_id = os.id) <> 1
     OR NOT EXISTS (SELECT 1 FROM public.ordens_servico_custodia_eventos
       WHERE os_id = os.id AND tipo = 'RECEBIMENTO_FILIAL' AND responsavel_usuario_id = os.aberta_por) THEN
    RAISE EXCEPTION 'OS: custódia inicial obrigatória e única' USING ERRCODE = '23514';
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
       <> 1 + n_propostas + n_decisoes OR
     (SELECT count(*) FROM public.eventos_auditoria WHERE entidade = 'ORDEM_SERVICO'
       AND entidade_id = os.id) <> 1 + n_propostas + n_decisoes THEN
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
  END LOOP;
END $$;


CREATE OR REPLACE FUNCTION public.korus_os_limitar_insert_runtime() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE os public.ordens_servico%ROWTYPE;
  xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
  proxima INTEGER;
BEGIN
  IF session_user <> 'korus_runtime' THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'ordens_servico' THEN
    IF NEW.situacao <> 'RECEBIDA' OR NEW.motivo_encerramento IS NOT NULL THEN
      RAISE EXCEPTION 'OS deve nascer RECEBIDA' USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT * INTO os FROM public.ordens_servico WHERE id = NEW.os_id FOR UPDATE;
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
           ('AGUARDANDO_DECISAO', 'AUTORIZADA', 'RECUSADA_AGUARDANDO_RETIRADA')) THEN
        RAISE EXCEPTION 'recibo exige mutação correspondente na mesma transação'
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_limitar_insert_runtime() FROM PUBLIC, korus_runtime;

CREATE OR REPLACE FUNCTION public.korus_os_limitar_transicao_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
  IF current_user = 'korus_runtime' AND NOT (
    NEW.motivo_encerramento IS NOT DISTINCT FROM OLD.motivo_encerramento AND (
    (OLD.situacao IN ('RECEBIDA', 'EM_DIAGNOSTICO')
      AND NEW.situacao = 'AGUARDANDO_DECISAO'
      AND EXISTS (SELECT 1 FROM public.ordens_servico_propostas p
        WHERE p.os_id = OLD.id AND p.empresa_id = OLD.empresa_id
          AND p.filial_id = OLD.filial_id AND p.numero_versao = 1
          AND p.situacao = 'AGUARDANDO_DECISAO'
          AND p.xmin::TEXT = (txid_current() % 4294967296)::TEXT))
    OR (OLD.situacao IN ('AGUARDANDO_DECISAO', 'AUTORIZADA', 'EM_EXECUCAO')
      AND NEW.situacao = 'AGUARDANDO_DECISAO'
      AND EXISTS (SELECT 1 FROM public.ordens_servico_propostas p
        WHERE p.os_id = OLD.id AND p.empresa_id = OLD.empresa_id
          AND p.filial_id = OLD.filial_id AND p.situacao = 'SUBSTITUIDA'
          AND p.xmin::TEXT = (txid_current() % 4294967296)::TEXT
          AND p.numero_versao = (SELECT max(numero_versao)
            FROM public.ordens_servico_propostas WHERE os_id = OLD.id)))
    )
  ) THEN
    RAISE EXCEPTION 'transição exige comando autorizado e auditado' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_limitar_transicao_runtime() FROM PUBLIC, korus_runtime;

-- A conferência diferida original só reconhecia dois comandos. Agora cada
-- recibo adicional tem um evento próprio no XID, sem aceitar auditoria avulsa.
CREATE OR REPLACE FUNCTION public.korus_os_conferir_commit_runtime() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE os_uuid UUID; xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
  recibo_versao INTEGER;
BEGIN
  IF session_user <> 'korus_runtime' THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME = 'eventos_auditoria' THEN
    IF NEW.entidade NOT IN ('ORDEM_SERVICO', 'ORDEM_SERVICO_LINK')
       AND NEW.acao NOT IN ('ABRIR_OS_RECEPCAO', 'PUBLICAR_PROPOSTA_OS',
         'DECIDIR_PROPOSTA_OS', 'EMITIR_LINK_OS', 'REVOGAR_LINK_OS') THEN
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
      ('ABRIR_OS_RECEPCAO', 'PUBLICAR_PROPOSTA_OS', 'DECIDIR_PROPOSTA_OS') THEN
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
    IF NOT EXISTS (SELECT 1 FROM public.eventos_auditoria a
      WHERE a.entidade = 'ORDEM_SERVICO' AND a.entidade_id = os_uuid
        AND a.xmin::TEXT = xid_atual
        AND a.acao = CASE WHEN NEW.situacao = 'AGUARDANDO_DECISAO'
          THEN 'PUBLICAR_PROPOSTA_OS' ELSE 'DECIDIR_PROPOSTA_OS' END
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
REVOKE ALL ON FUNCTION public.korus_os_conferir_commit_runtime() FROM PUBLIC, korus_runtime;
CREATE CONSTRAINT TRIGGER os_decisao_agregado_commit
  AFTER INSERT ON public.ordens_servico_decisoes DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.korus_os_conferir_commit_runtime();

CREATE UNIQUE INDEX os_auditoria_link_acao_unica ON public.eventos_auditoria (entidade_id, acao)
  WHERE entidade = 'ORDEM_SERVICO_LINK' AND acao IN ('EMITIR_LINK_OS', 'REVOGAR_LINK_OS');

-- Esta função privada é a única que pode criar uma decisão. A sessão SQL
-- continua sendo korus_runtime, mas a função tem somente as escritas abaixo.
CREATE FUNCTION public.korus_os_decidir_nucleo(
  p_os UUID, p_versao INTEGER, p_tipo TEXT, p_chave UUID, p_origem TEXT,
  p_cliente TEXT, p_referencia TEXT, p_link UUID, p_hash CHAR(64)
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
DECLARE os public.ordens_servico%ROWTYPE;
  proposta public.ordens_servico_propostas%ROWTYPE;
  decisao public.ordens_servico_decisoes%ROWTYPE;
  link public.ordens_servico_links_decisao%ROWTYPE;
  recibo public.ordens_servico_recibo_eventos%ROWTYPE;
  v_ator UUID; v_agora TIMESTAMPTZ(3); v_situacao TEXT; v_conteudo JSONB;
BEGIN
  IF p_tipo NOT IN ('AUTORIZADA','RECUSADA') OR p_versao < 1 THEN
    RETURN '{"erro":"VALIDATION"}'::JSONB;
  END IF;
  SELECT * INTO os FROM public.ordens_servico WHERE id = p_os FOR UPDATE;
  IF os.id IS NULL THEN RETURN '{"erro":"INVALID"}'::JSONB; END IF;
  SELECT * INTO proposta FROM public.ordens_servico_propostas
    WHERE os_id = p_os ORDER BY numero_versao DESC LIMIT 1 FOR UPDATE;
  IF proposta.id IS NULL OR proposta.numero_versao <> p_versao THEN
    RETURN '{"erro":"INVALID"}'::JSONB;
  END IF;
  IF p_origem = 'PRESENCIAL' THEN
    v_ator := NULLIF(current_setting('app.current_usuario_id', true), '')::UUID;
    IF v_ator IS NULL OR p_cliente IS NULL OR p_referencia IS NULL
       OR btrim(p_cliente) = '' OR btrim(p_referencia) = ''
       OR char_length(p_cliente) > 200 OR char_length(p_referencia) > 1000
       OR os.empresa_id IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
       OR os.filial_id IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id', true), '')::UUID
       OR current_setting('app.current_perfil', true) NOT IN ('ADMINISTRADOR','OPERACIONAL')
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR NOT public.korus_authorization_contexto_atual_valido() THEN
      RETURN '{"erro":"INVALID"}'::JSONB;
    END IF;
  ELSIF p_origem = 'LINK' THEN
    IF p_link IS NULL OR p_hash IS NULL OR p_cliente IS NOT NULL OR p_referencia IS NOT NULL THEN
      RETURN '{"erro":"INVALID"}'::JSONB;
    END IF;
    SELECT * INTO link FROM public.ordens_servico_links_decisao
      WHERE id = p_link FOR UPDATE;
    IF link.id IS NULL OR link.token_hash <> p_hash OR link.os_id <> os.id
       OR link.proposta_id <> proposta.id OR link.numero_versao <> p_versao
       OR link.empresa_id <> os.empresa_id OR link.filial_id <> os.filial_id
       OR NOT EXISTS (SELECT 1 FROM public.filiais f JOIN public.empresas e
         ON e.id = f.empresa_id WHERE f.id = os.filial_id
           AND f.empresa_id = os.empresa_id AND f.ativa AND e.status = 'ATIVA') THEN
      RETURN '{"erro":"INVALID"}'::JSONB;
    END IF;
  ELSE
    RETURN '{"erro":"INVALID"}'::JSONB;
  END IF;
  SELECT * INTO decisao FROM public.ordens_servico_decisoes
    WHERE proposta_id = proposta.id;
  IF decisao.id IS NOT NULL THEN
    IF decisao.chave_idempotencia = p_chave AND decisao.tipo = p_tipo
       AND decisao.origem = p_origem
       AND decisao.usuario_id IS NOT DISTINCT FROM v_ator
       AND decisao.cliente_identificacao IS NOT DISTINCT FROM p_cliente
       AND decisao.referencia_manifestacao IS NOT DISTINCT FROM p_referencia
       AND decisao.link_id IS NOT DISTINCT FROM p_link THEN
      RETURN jsonb_build_object('repetido', true, 'decisaoId', decisao.id,
        'situacao', CASE WHEN decisao.tipo = 'AUTORIZADA' THEN 'AUTORIZADA'
          ELSE 'RECUSADA_AGUARDANDO_RETIRADA' END,
        'numeroVersao', decisao.numero_versao);
    END IF;
    RETURN '{"erro":"CONFLICT"}'::JSONB;
  END IF;
  IF os.situacao <> 'AGUARDANDO_DECISAO' OR proposta.situacao <> 'AGUARDANDO_DECISAO' THEN
    RETURN '{"erro":"CONFLICT"}'::JSONB;
  END IF;
  IF p_origem = 'LINK' AND (link.revogado_em IS NOT NULL
    OR link.consumido_em IS NOT NULL OR link.expira_em <= clock_timestamp()) THEN
    RETURN '{"erro":"INVALID"}'::JSONB;
  END IF;
  INSERT INTO public.chaves_os(empresa_id, chave) VALUES (os.empresa_id, p_chave)
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN '{"erro":"CONFLICT"}'::JSONB; END IF;
  v_agora := date_trunc('milliseconds', clock_timestamp());
  v_situacao := CASE WHEN p_tipo = 'AUTORIZADA' THEN 'AUTORIZADA'
    ELSE 'RECUSADA_AGUARDANDO_RETIRADA' END;
  INSERT INTO public.ordens_servico_decisoes(empresa_id,filial_id,os_id,proposta_id,
    numero_versao,tipo,origem,cliente_identificacao,referencia_manifestacao,
    usuario_id,link_id,chave_idempotencia,decidida_em)
    VALUES (os.empresa_id,os.filial_id,os.id,proposta.id,p_versao,p_tipo,p_origem,
      p_cliente,p_referencia,v_ator,p_link,p_chave,v_agora) RETURNING * INTO decisao;
  UPDATE public.ordens_servico_propostas SET situacao = p_tipo::public.proposta_situacao
    WHERE id = proposta.id AND situacao = 'AGUARDANDO_DECISAO';
  IF NOT FOUND THEN RAISE EXCEPTION 'decisão concorrente' USING ERRCODE = '23514'; END IF;
  UPDATE public.ordens_servico SET situacao = v_situacao::public.ordem_servico_situacao,
    atualizada_em = v_agora WHERE id = os.id AND situacao = 'AGUARDANDO_DECISAO';
  IF NOT FOUND THEN RAISE EXCEPTION 'decisão concorrente' USING ERRCODE = '23514'; END IF;
  IF p_link IS NOT NULL THEN
    UPDATE public.ordens_servico_links_decisao SET consumido_em = v_agora WHERE id = p_link;
  END IF;
  UPDATE public.ordens_servico_links_decisao SET revogado_em = v_agora
    WHERE proposta_id = proposta.id AND id IS DISTINCT FROM p_link
      AND revogado_em IS NULL AND consumido_em IS NULL;
  SELECT * INTO recibo FROM public.ordens_servico_recibo_eventos
    WHERE os_id = os.id ORDER BY versao DESC LIMIT 1;
  v_conteudo := recibo.conteudo || jsonb_build_object('situacao', v_situacao,
    'decisao', jsonb_build_object('tipo', p_tipo, 'origem', p_origem,
      'numeroVersao', p_versao, 'usuarioId', v_ator,
      'clienteIdentificacao', p_cliente, 'referenciaManifestacao', p_referencia,
      'decididaEm', to_char(v_agora AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
  INSERT INTO public.ordens_servico_recibo_eventos
    (id,empresa_id,filial_id,os_id,versao,conteudo,gerado_por)
    VALUES (gen_random_uuid(),os.empresa_id,os.filial_id,os.id,recibo.versao+1,
      v_conteudo,v_ator);
  INSERT INTO public.eventos_auditoria
    (id,ator_tipo,ator_usuario_id,ator_identificador_tecnico,acao,entidade,
      entidade_id,resultado,escopo,empresa_id,filial_id,antes,depois)
    VALUES (gen_random_uuid(),CASE WHEN p_origem = 'LINK' THEN 'SISTEMA'::public.ator_auditoria_tipo
      ELSE 'USUARIO'::public.ator_auditoria_tipo END,v_ator,
      CASE WHEN p_origem = 'LINK' THEN 'os.public_link' ELSE NULL END,
      'DECIDIR_PROPOSTA_OS','ORDEM_SERVICO',os.id,'SUCESSO','OPERACIONAL',
      os.empresa_id,os.filial_id,'{"situacao":"AGUARDANDO_DECISAO"}'::JSONB,
      jsonb_build_object('situacao',v_situacao,'recibo',jsonb_build_object('versao',recibo.versao+1),
        'proposta',jsonb_build_object('id',proposta.id,'numeroVersao',p_versao),
        'decisao',jsonb_build_object('tipo',p_tipo,'origem',p_origem)));
  RETURN jsonb_build_object('repetido',false,'decisaoId',decisao.id,
    'situacao',v_situacao,'numeroVersao',p_versao);
END $$;
REVOKE ALL ON FUNCTION public.korus_os_decidir_nucleo(UUID,INTEGER,TEXT,UUID,TEXT,TEXT,TEXT,UUID,CHAR)
  FROM PUBLIC, korus_runtime;

CREATE FUNCTION public.korus_os_decidir_presencial(p_os UUID,p_versao INTEGER,p_tipo TEXT,
  p_chave UUID,p_cliente TEXT,p_referencia TEXT) RETURNS JSONB
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT public.korus_os_decidir_nucleo(p_os,p_versao,p_tipo,p_chave,
    'PRESENCIAL',p_cliente,p_referencia,NULL,NULL);
$$;
REVOKE ALL ON FUNCTION public.korus_os_decidir_presencial(UUID,INTEGER,TEXT,UUID,TEXT,TEXT)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_os_decidir_presencial(UUID,INTEGER,TEXT,UUID,TEXT,TEXT)
  TO korus_runtime;

CREATE FUNCTION public.korus_os_consultar_link(p_hash CHAR(64)) RETURNS JSONB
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
    'condicoesGarantia',p.condicoes_garantia,'expiraEm',l.expira_em);
END $$;
REVOKE ALL ON FUNCTION public.korus_os_consultar_link(CHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_os_consultar_link(CHAR) TO korus_runtime;

CREATE FUNCTION public.korus_os_decidir_link(p_hash CHAR(64),p_versao INTEGER,
  p_tipo TEXT,p_chave UUID) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE l public.ordens_servico_links_decisao%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.ordens_servico_links_decisao WHERE token_hash = p_hash;
  IF l.id IS NULL THEN RETURN '{"erro":"INVALID"}'::JSONB; END IF;
  PERFORM set_config('app.current_empresa_id', l.empresa_id::TEXT, true);
  PERFORM set_config('app.current_filial_id', l.filial_id::TEXT, true);
  RETURN public.korus_os_decidir_nucleo(l.os_id,p_versao,p_tipo,p_chave,
    'LINK',NULL,NULL,l.id,p_hash);
END $$;
REVOKE ALL ON FUNCTION public.korus_os_decidir_link(CHAR,INTEGER,TEXT,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_os_decidir_link(CHAR,INTEGER,TEXT,UUID) TO korus_runtime;

CREATE FUNCTION public.korus_os_emitir_link(p_os UUID,p_proposta UUID,p_chave UUID,
  p_hash CHAR(64)) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE os public.ordens_servico%ROWTYPE;
  p public.ordens_servico_propostas%ROWTYPE;
  l public.ordens_servico_links_decisao%ROWTYPE;
  v_ator UUID; v_agora TIMESTAMPTZ(3);
BEGIN
  v_ator := NULLIF(current_setting('app.current_usuario_id', true), '')::UUID;
  IF v_ator IS NULL OR current_setting('app.current_perfil', true)
     NOT IN ('ADMINISTRADOR','OPERACIONAL')
     OR current_setting('app.current_access', true) <> 'READ_WRITE'
     OR NOT public.korus_authorization_contexto_atual_valido() THEN
    RETURN '{"erro":"INVALID"}'::JSONB;
  END IF;
  SELECT * INTO os FROM public.ordens_servico WHERE id = p_os FOR UPDATE;
  IF os.id IS NULL OR os.empresa_id IS DISTINCT FROM
       NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
     OR os.filial_id IS DISTINCT FROM
       NULLIF(current_setting('app.current_filial_id', true), '')::UUID THEN
    RETURN '{"erro":"INVALID"}'::JSONB;
  END IF;
  SELECT * INTO l FROM public.ordens_servico_links_decisao
    WHERE empresa_id = os.empresa_id AND chave_idempotencia = p_chave;
  IF l.id IS NOT NULL THEN
    IF l.os_id = p_os AND l.proposta_id = p_proposta AND l.emitido_por = v_ator THEN
      RETURN jsonb_build_object('repetido',true,'linkId',l.id,'expiraEm',l.expira_em,
        'numeroVersao',l.numero_versao);
    END IF;
    RETURN '{"erro":"CONFLICT"}'::JSONB;
  END IF;
  SELECT * INTO p FROM public.ordens_servico_propostas WHERE id = p_proposta
    AND os_id = p_os ORDER BY numero_versao DESC LIMIT 1;
  IF p.id IS NULL OR os.situacao <> 'AGUARDANDO_DECISAO'
     OR p.situacao <> 'AGUARDANDO_DECISAO'
     OR p.numero_versao <> (SELECT max(numero_versao)
       FROM public.ordens_servico_propostas WHERE os_id = p_os) THEN
    RETURN '{"erro":"CONFLICT"}'::JSONB;
  END IF;
  IF EXISTS (SELECT 1 FROM public.ordens_servico_links_decisao
    WHERE proposta_id = p.id AND revogado_em IS NULL AND consumido_em IS NULL
      AND expira_em > clock_timestamp()) THEN
    RETURN '{"erro":"CONFLICT"}'::JSONB;
  END IF;
  INSERT INTO public.chaves_os(empresa_id,chave) VALUES(os.empresa_id,p_chave)
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN '{"erro":"CONFLICT"}'::JSONB; END IF;
  v_agora := date_trunc('milliseconds',clock_timestamp());
  INSERT INTO public.ordens_servico_links_decisao
    (empresa_id,filial_id,os_id,proposta_id,numero_versao,token_hash,
      chave_idempotencia,emitido_por,emitido_em,expira_em)
    VALUES (os.empresa_id,os.filial_id,os.id,p.id,p.numero_versao,p_hash,
      p_chave,v_ator,v_agora,v_agora + interval '48 hours') RETURNING * INTO l;
  INSERT INTO public.eventos_auditoria
    (id,ator_tipo,ator_usuario_id,acao,entidade,entidade_id,resultado,escopo,
      empresa_id,filial_id,antes,depois)
    VALUES (gen_random_uuid(),'USUARIO',v_ator,'EMITIR_LINK_OS','ORDEM_SERVICO_LINK',
      l.id,'SUCESSO','OPERACIONAL',os.empresa_id,os.filial_id,'{}'::JSONB,
      jsonb_build_object('osId',os.id,'propostaId',p.id,'numeroVersao',p.numero_versao,
        'expiraEm',l.expira_em));
  RETURN jsonb_build_object('repetido',false,'linkId',l.id,'expiraEm',l.expira_em,
    'numeroVersao',l.numero_versao);
END $$;
REVOKE ALL ON FUNCTION public.korus_os_emitir_link(UUID,UUID,UUID,CHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_os_emitir_link(UUID,UUID,UUID,CHAR) TO korus_runtime;

CREATE FUNCTION public.korus_os_revogar_link(p_os UUID,p_link UUID,p_chave UUID) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE os public.ordens_servico%ROWTYPE;
  l public.ordens_servico_links_decisao%ROWTYPE;
  v_ator UUID; v_agora TIMESTAMPTZ(3);
BEGIN
  v_ator := NULLIF(current_setting('app.current_usuario_id', true), '')::UUID;
  IF v_ator IS NULL OR current_setting('app.current_perfil', true)
      NOT IN ('ADMINISTRADOR','OPERACIONAL')
      OR current_setting('app.current_access', true) <> 'READ_WRITE'
      OR NOT public.korus_authorization_contexto_atual_valido() THEN
    RETURN '{"erro":"INVALID"}'::JSONB;
  END IF;
  SELECT * INTO os FROM public.ordens_servico WHERE id = p_os FOR UPDATE;
  IF os.id IS NULL OR os.empresa_id IS DISTINCT FROM
      NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
      OR os.filial_id IS DISTINCT FROM
      NULLIF(current_setting('app.current_filial_id', true), '')::UUID THEN
    RETURN '{"erro":"INVALID"}'::JSONB;
  END IF;
  SELECT * INTO l FROM public.ordens_servico_links_decisao WHERE id = p_link FOR UPDATE;
  IF l.id IS NULL OR l.os_id <> p_os THEN RETURN '{"erro":"INVALID"}'::JSONB; END IF;
  IF l.chave_revogacao = p_chave THEN
    RETURN jsonb_build_object('repetido',true,'linkId',l.id);
  END IF;
  IF l.revogado_em IS NOT NULL OR l.consumido_em IS NOT NULL
     OR l.expira_em <= clock_timestamp() THEN RETURN '{"erro":"CONFLICT"}'::JSONB; END IF;
  INSERT INTO public.chaves_os(empresa_id,chave) VALUES(os.empresa_id,p_chave)
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN '{"erro":"CONFLICT"}'::JSONB; END IF;
  v_agora := date_trunc('milliseconds',clock_timestamp());
  UPDATE public.ordens_servico_links_decisao SET revogado_em = v_agora,
    chave_revogacao = p_chave WHERE id = l.id;
  INSERT INTO public.eventos_auditoria
    (id,ator_tipo,ator_usuario_id,acao,entidade,entidade_id,resultado,escopo,
      empresa_id,filial_id,antes,depois)
    VALUES (gen_random_uuid(),'USUARIO',v_ator,'REVOGAR_LINK_OS','ORDEM_SERVICO_LINK',
      l.id,'SUCESSO','OPERACIONAL',os.empresa_id,os.filial_id,'{}'::JSONB,
      jsonb_build_object('osId',os.id,'propostaId',l.proposta_id,
        'numeroVersao',l.numero_versao));
  RETURN jsonb_build_object('repetido',false,'linkId',l.id);
END $$;
REVOKE ALL ON FUNCTION public.korus_os_revogar_link(UUID,UUID,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_os_revogar_link(UUID,UUID,UUID) TO korus_runtime;

COMMIT;



