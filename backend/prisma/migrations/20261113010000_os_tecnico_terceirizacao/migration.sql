BEGIN;

ALTER TABLE public.ordens_servico
    ADD COLUMN tecnico_usuario_id UUID,
    ADD COLUMN tecnico_atribuido_por UUID,
    ADD COLUMN tecnico_atribuido_em TIMESTAMPTZ(3),
    ADD CONSTRAINT ordens_servico_tecnico_atribuido_por_fkey
        FOREIGN KEY (tecnico_atribuido_por) REFERENCES public.usuarios(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    ADD CONSTRAINT ordens_servico_tecnico_atribuicao_completa_check
        CHECK ((tecnico_usuario_id IS NULL AND tecnico_atribuido_por IS NULL
            AND tecnico_atribuido_em IS NULL)
            OR (tecnico_usuario_id IS NOT NULL AND tecnico_atribuido_por IS NOT NULL
            AND tecnico_atribuido_em IS NOT NULL));

ALTER TABLE public.usuarios
    ADD CONSTRAINT usuarios_id_empresa_id_filial_id_key
    UNIQUE (id, empresa_id, filial_id);

ALTER TABLE public.ordens_servico
    ADD CONSTRAINT ordens_servico_tecnico_empresa_filial_fkey
    FOREIGN KEY (tecnico_usuario_id, empresa_id, filial_id)
    REFERENCES public.usuarios (id, empresa_id, filial_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE INDEX ordens_servico_tecnico_usuario_id_idx
    ON public.ordens_servico (empresa_id, filial_id, tecnico_usuario_id);

CREATE TABLE public.ordens_servico_custodia_terceiros (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    os_id UUID NOT NULL,
    tipo public.os_custodia_evento_tipo NOT NULL
        CHECK (tipo IN ('SAIDA_TERCEIRO', 'RETORNO_FILIAL')),
    responsavel_usuario_id UUID NOT NULL,
    observacao TEXT
        CHECK (observacao IS NULL OR
            (char_length(observacao) <= 500 AND btrim(observacao) <> '')),
    ocorrido_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ordens_servico_custodia_terceiros_os_fkey
        FOREIGN KEY (os_id, empresa_id, filial_id)
        REFERENCES public.ordens_servico (id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT ordens_servico_custodia_terceiros_responsavel_fkey
        FOREIGN KEY (responsavel_usuario_id) REFERENCES public.usuarios (id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX ordens_servico_custodia_terceiros_timeline_idx
    ON public.ordens_servico_custodia_terceiros
    (empresa_id, filial_id, os_id, ocorrido_em, id);

ALTER TABLE public.ordens_servico_custodia_terceiros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_custodia_terceiros FORCE ROW LEVEL SECURITY;

CREATE POLICY ordens_servico_custodia_terceiros_migrator
    ON public.ordens_servico_custodia_terceiros TO korus_migrator
    USING (true) WITH CHECK (true);

CREATE POLICY ordens_servico_custodia_terceiros_select
    ON public.ordens_servico_custodia_terceiros FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY ordens_servico_custodia_terceiros_insert
    ON public.ordens_servico_custodia_terceiros FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND responsavel_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

REVOKE ALL ON public.ordens_servico_custodia_terceiros FROM PUBLIC, korus_runtime;
GRANT SELECT, INSERT ON public.ordens_servico_custodia_terceiros TO korus_runtime;
GRANT UPDATE (tecnico_usuario_id, tecnico_atribuido_por, tecnico_atribuido_em)
    ON public.ordens_servico TO korus_runtime;

CREATE POLICY ordens_servico_update_tecnico_atribuido
    ON public.ordens_servico FOR UPDATE TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND tecnico_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'OPERACIONAL'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    )
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND tecnico_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'OPERACIONAL'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY ordens_servico_propostas_insert_tecnico_atribuido
    ON public.ordens_servico_propostas FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND publicada_por = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND situacao = 'RASCUNHO'
        AND taxa_diagnostico IS NULL
        AND taxa_diagnostico_autorizada_previamente IS NULL
        AND (SELECT current_setting('app.current_perfil', true)) = 'OPERACIONAL'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND EXISTS (
            SELECT 1 FROM public.ordens_servico os
            WHERE os.id = ordens_servico_propostas.os_id
              AND os.empresa_id = ordens_servico_propostas.empresa_id
              AND os.filial_id = ordens_servico_propostas.filial_id
              AND os.tecnico_usuario_id =
                (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        )
    );

CREATE POLICY ordens_servico_proposta_itens_insert_tecnico_atribuido
    ON public.ordens_servico_proposta_itens FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'OPERACIONAL'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND EXISTS (
            SELECT 1
            FROM public.ordens_servico_propostas p
            JOIN public.ordens_servico os
              ON os.id = p.os_id
             AND os.empresa_id = p.empresa_id
             AND os.filial_id = p.filial_id
            WHERE p.id = ordens_servico_proposta_itens.proposta_id
              AND p.os_id = ordens_servico_proposta_itens.os_id
              AND p.empresa_id = ordens_servico_proposta_itens.empresa_id
              AND p.filial_id = ordens_servico_proposta_itens.filial_id
              AND p.publicada_por =
                (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
              AND p.situacao = 'RASCUNHO'
              AND os.tecnico_usuario_id =
                (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        )
    );

CREATE POLICY ordens_servico_propostas_publicar_tecnico_atribuido
    ON public.ordens_servico_propostas FOR UPDATE TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND publicada_por = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND situacao = 'RASCUNHO'
        AND (SELECT current_setting('app.current_perfil', true)) = 'OPERACIONAL'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND EXISTS (
            SELECT 1 FROM public.ordens_servico os
            WHERE os.id = ordens_servico_propostas.os_id
              AND os.empresa_id = ordens_servico_propostas.empresa_id
              AND os.filial_id = ordens_servico_propostas.filial_id
              AND os.tecnico_usuario_id =
                (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        )
    )
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND publicada_por = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND situacao = 'AGUARDANDO_DECISAO'
        AND (SELECT current_setting('app.current_perfil', true)) = 'OPERACIONAL'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND EXISTS (
            SELECT 1 FROM public.ordens_servico os
            WHERE os.id = ordens_servico_propostas.os_id
              AND os.empresa_id = ordens_servico_propostas.empresa_id
              AND os.filial_id = ordens_servico_propostas.filial_id
              AND os.tecnico_usuario_id =
                (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        )
    );

CREATE FUNCTION public.korus_os_validar_atribuicao_tecnico() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    IF NEW.tecnico_usuario_id IS NOT DISTINCT FROM OLD.tecnico_usuario_id
       AND NEW.tecnico_atribuido_por IS NOT DISTINCT FROM OLD.tecnico_atribuido_por
       AND NEW.tecnico_atribuido_em IS NOT DISTINCT FROM OLD.tecnico_atribuido_em THEN
        RETURN NEW;
    END IF;

    IF session_user <> 'korus_runtime'
       OR current_setting('app.current_perfil', true) IS DISTINCT FROM 'ADMINISTRADOR'
       OR current_setting('app.current_access', true) IS DISTINCT FROM 'READ_WRITE'
       OR NOT public.korus_authorization_contexto_atual_valido()
       OR NEW.tecnico_usuario_id IS NULL
       OR NEW.tecnico_atribuido_por IS DISTINCT FROM
            NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
       OR NEW.tecnico_atribuido_em IS NULL
       OR NOT EXISTS (
            SELECT 1 FROM public.usuarios u
            WHERE u.id = NEW.tecnico_usuario_id
              AND u.empresa_id = NEW.empresa_id
              AND u.filial_id = NEW.filial_id
              AND u.perfil = 'OPERACIONAL'
              AND u.estado = 'ATIVA'
              AND u.habilitada
       ) THEN
        RAISE EXCEPTION 'atribuição exige administrador e técnico ativo da filial'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_validar_atribuicao_tecnico() FROM PUBLIC, korus_runtime;
CREATE TRIGGER ordens_servico_validar_atribuicao_tecnico
BEFORE UPDATE ON public.ordens_servico
FOR EACH ROW EXECUTE FUNCTION public.korus_os_validar_atribuicao_tecnico();

CREATE OR REPLACE FUNCTION public.korus_os_limitar_transicao_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
  perfil TEXT := current_setting('app.current_perfil', true);
  usuario UUID := NULLIF(current_setting('app.current_usuario_id', true), '')::UUID;
  autorizado BOOLEAN;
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
  IF NEW.motivo_encerramento IS DISTINCT FROM OLD.motivo_encerramento
     OR NOT public.korus_authorization_contexto_atual_valido() THEN
    RAISE EXCEPTION 'transição exige comando autorizado e auditado'
        USING ERRCODE = '23514';
  END IF;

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
      AND autorizado)
    OR (OLD.situacao IN ('AGUARDANDO_DECISAO', 'AUTORIZADA', 'EM_EXECUCAO')
      AND NEW.situacao = 'AGUARDANDO_DECISAO'
      AND EXISTS (SELECT 1 FROM public.ordens_servico_propostas p
        WHERE p.os_id = OLD.id AND p.empresa_id = OLD.empresa_id
          AND p.filial_id = OLD.filial_id AND p.situacao = 'SUBSTITUIDA'
          AND p.xmin::TEXT = xid_atual
          AND p.numero_versao = (SELECT max(numero_versao)
            FROM public.ordens_servico_propostas WHERE os_id = OLD.id))
      AND autorizado)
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
  ) THEN
    RAISE EXCEPTION 'transição exige comando autorizado e auditado'
        USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_limitar_transicao_runtime() FROM PUBLIC, korus_runtime;

CREATE FUNCTION public.korus_os_validar_custodia_terceiro() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE os public.ordens_servico%ROWTYPE;
  proposta public.ordens_servico_propostas%ROWTYPE;
  saidas INTEGER; retornos INTEGER;
BEGIN
  IF session_user <> 'korus_runtime' THEN RETURN NEW; END IF;
  IF NEW.empresa_id IS DISTINCT FROM
        NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
     OR NEW.filial_id IS DISTINCT FROM
        NULLIF(current_setting('app.current_filial_id', true), '')::UUID
     OR NEW.responsavel_usuario_id IS DISTINCT FROM
        NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
     OR NOT public.korus_authorization_contexto_atual_valido() THEN
    RAISE EXCEPTION 'custódia exige contexto da filial autorizada'
        USING ERRCODE = '42501';
  END IF;

  SELECT * INTO STRICT os FROM public.ordens_servico
  WHERE id = NEW.os_id AND empresa_id = NEW.empresa_id
    AND filial_id = NEW.filial_id FOR UPDATE;
  IF current_setting('app.current_perfil', true) = 'OPERACIONAL'
     AND os.tecnico_usuario_id IS DISTINCT FROM NEW.responsavel_usuario_id THEN
    RAISE EXCEPTION 'custódia exige técnico atribuído'
        USING ERRCODE = '42501';
  END IF;

  SELECT count(*) FILTER (WHERE tipo = 'SAIDA_TERCEIRO'),
         count(*) FILTER (WHERE tipo = 'RETORNO_FILIAL')
    INTO saidas, retornos
  FROM public.ordens_servico_custodia_terceiros
  WHERE os_id = NEW.os_id;

  SELECT * INTO proposta FROM public.ordens_servico_propostas
  WHERE os_id = NEW.os_id ORDER BY numero_versao DESC LIMIT 1;
  IF proposta.id IS NULL OR proposta.situacao <> 'AUTORIZADA' THEN
    RAISE EXCEPTION 'custódia externa exige proposta autorizada vigente'
        USING ERRCODE = '23514';
  END IF;

  IF NEW.tipo = 'SAIDA_TERCEIRO' THEN
    IF os.situacao NOT IN ('AUTORIZADA', 'EM_EXECUCAO')
       OR saidas <> retornos
       OR NEW.observacao IS NULL OR btrim(NEW.observacao) = '' THEN
      RAISE EXCEPTION 'saída exige autorização vigente e prestador identificado'
          USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.tipo = 'RETORNO_FILIAL' THEN
    IF os.situacao <> 'EM_TERCEIRO' OR saidas <> retornos + 1 THEN
      RAISE EXCEPTION 'retorno exige OS em custódia do prestador'
          USING ERRCODE = '23514';
    END IF;
  ELSE
    RAISE EXCEPTION 'tipo de custódia externa inválido'
        USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_validar_custodia_terceiro() FROM PUBLIC, korus_runtime;
CREATE TRIGGER os_custodia_terceiros_validar_insert
BEFORE INSERT ON public.ordens_servico_custodia_terceiros
FOR EACH ROW EXECUTE FUNCTION public.korus_os_validar_custodia_terceiro();

CREATE FUNCTION public.korus_os_exigir_mutacao_tecnica_auditada() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
  os public.ordens_servico%ROWTYPE;
  evento public.ordens_servico_custodia_terceiros%ROWTYPE;
  auditoria public.eventos_auditoria%ROWTYPE;
  custodia_anterior TEXT;
  acao_esperada TEXT;
  entidade_esperada TEXT;
  entidade_id_esperada UUID;
  situacao_antes TEXT;
  payload_depois JSONB;
BEGIN
  IF session_user <> 'korus_runtime' THEN RETURN NULL; END IF;

  IF TG_TABLE_NAME = 'eventos_auditoria' THEN
    IF NEW.entidade = 'ORDEM_SERVICO_TECNICO'
       AND NEW.acao IN ('ATRIBUIR_TECNICO_OS', 'INICIAR_DIAGNOSTICO_OS',
                        'INICIAR_EXECUCAO_OS') THEN
      SELECT * INTO os FROM public.ordens_servico
      WHERE id = NEW.entidade_id AND empresa_id = NEW.empresa_id
        AND filial_id = NEW.filial_id AND xmin::TEXT = xid_atual;
      IF NOT FOUND OR NEW.ator_usuario_id <>
            NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
         OR NEW.escopo <> 'OPERACIONAL' OR NEW.resultado <> 'SUCESSO'
         OR (NEW.acao = 'ATRIBUIR_TECNICO_OS' AND
           (NEW.depois->>'tecnicoUsuarioId' IS DISTINCT FROM os.tecnico_usuario_id::TEXT
            OR NEW.depois->>'tecnicoAtribuidoPor' IS DISTINCT FROM os.tecnico_atribuido_por::TEXT))
         OR (NEW.acao = 'INICIAR_DIAGNOSTICO_OS' AND
           (os.situacao <> 'EM_DIAGNOSTICO'
            OR NEW.depois IS DISTINCT FROM '{"situacao":"EM_DIAGNOSTICO"}'::JSONB))
         OR (NEW.acao = 'INICIAR_EXECUCAO_OS' AND
           (os.situacao <> 'EM_EXECUCAO'
            OR NEW.depois->>'situacao' IS DISTINCT FROM 'EM_EXECUCAO')) THEN
        RAISE EXCEPTION 'auditoria técnica exige mutação correspondente na mesma transação'
            USING ERRCODE = '23514';
      END IF;
      RETURN NULL;
    ELSIF NEW.entidade = 'ORDEM_SERVICO_CUSTODIA'
       AND NEW.acao IN ('REGISTRAR_SAIDA_TERCEIRO_OS',
                        'REGISTRAR_RETORNO_TERCEIRO_OS') THEN
      SELECT * INTO evento FROM public.ordens_servico_custodia_terceiros
      WHERE id = NEW.entidade_id AND xmin::TEXT = xid_atual;
      IF NOT FOUND OR NEW.ator_usuario_id IS DISTINCT FROM evento.responsavel_usuario_id
         OR NEW.empresa_id IS DISTINCT FROM evento.empresa_id
         OR NEW.filial_id IS DISTINCT FROM evento.filial_id
         OR NEW.escopo <> 'OPERACIONAL' OR NEW.resultado <> 'SUCESSO'
         OR NEW.depois ? 'observacao' THEN
        RAISE EXCEPTION 'auditoria de custódia exige evento correspondente na mesma transação'
            USING ERRCODE = '23514';
      END IF;
      RETURN NULL;
    ELSIF NEW.entidade IN ('ORDEM_SERVICO_TECNICO', 'ORDEM_SERVICO_CUSTODIA') THEN
      RAISE EXCEPTION 'evento técnico de auditoria não suportado'
          USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END IF;

  IF TG_TABLE_NAME = 'ordens_servico_custodia_terceiros' THEN
    evento := NEW;
    SELECT * INTO os FROM public.ordens_servico
    WHERE id = evento.os_id AND xmin::TEXT = xid_atual;
    IF NOT FOUND
       OR (evento.tipo = 'SAIDA_TERCEIRO' AND os.situacao <> 'EM_TERCEIRO')
       OR (evento.tipo = 'RETORNO_FILIAL' AND os.situacao <> 'EM_EXECUCAO') THEN
      RAISE EXCEPTION 'custódia exige transição correspondente na mesma transação'
          USING ERRCODE = '23514';
    END IF;
    acao_esperada := CASE WHEN evento.tipo = 'SAIDA_TERCEIRO'
      THEN 'REGISTRAR_SAIDA_TERCEIRO_OS' ELSE 'REGISTRAR_RETORNO_TERCEIRO_OS' END;
    IF NOT EXISTS (
      SELECT 1 FROM public.eventos_auditoria a
      WHERE a.entidade = 'ORDEM_SERVICO_CUSTODIA'
        AND a.entidade_id = evento.id AND a.acao = acao_esperada
        AND a.xmin::TEXT = xid_atual
        AND a.ator_usuario_id = evento.responsavel_usuario_id
        AND a.empresa_id = evento.empresa_id AND a.filial_id = evento.filial_id
        AND a.depois = jsonb_build_object(
          'situacao', os.situacao::TEXT,
          'evento', jsonb_build_object(
            'id', evento.id,
            'tipo', evento.tipo::TEXT,
            'ocorridoEm', to_char(evento.ocorrido_em AT TIME ZONE 'UTC',
              'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'responsavelUsuarioId', evento.responsavel_usuario_id))
        AND NOT (a.depois ? 'observacao')
    ) THEN
      RAISE EXCEPTION 'custódia exige auditoria na mesma transação'
          USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END IF;

  IF TG_TABLE_NAME = 'ordens_servico' AND TG_OP = 'UPDATE' THEN
    IF NEW.tecnico_usuario_id IS DISTINCT FROM OLD.tecnico_usuario_id
       OR NEW.tecnico_atribuido_por IS DISTINCT FROM OLD.tecnico_atribuido_por
       OR NEW.tecnico_atribuido_em IS DISTINCT FROM OLD.tecnico_atribuido_em THEN
      IF NEW.situacao IS DISTINCT FROM OLD.situacao OR NOT EXISTS (
        SELECT 1 FROM public.eventos_auditoria a
        WHERE a.entidade = 'ORDEM_SERVICO_TECNICO'
          AND a.entidade_id = NEW.id AND a.acao = 'ATRIBUIR_TECNICO_OS'
          AND a.xmin::TEXT = xid_atual
          AND a.ator_usuario_id = NEW.tecnico_atribuido_por
          AND a.empresa_id = NEW.empresa_id AND a.filial_id = NEW.filial_id
          AND a.escopo = 'OPERACIONAL' AND a.resultado = 'SUCESSO'
          AND a.antes = jsonb_build_object(
            'tecnicoUsuarioId', OLD.tecnico_usuario_id,
            'tecnicoAtribuidoPor', OLD.tecnico_atribuido_por,
            'tecnicoAtribuidoEm', CASE WHEN OLD.tecnico_atribuido_em IS NULL
              THEN NULL ELSE to_char(OLD.tecnico_atribuido_em AT TIME ZONE 'UTC',
                'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END)
          AND a.depois = jsonb_build_object(
            'tecnicoUsuarioId', NEW.tecnico_usuario_id,
            'tecnicoAtribuidoPor', NEW.tecnico_atribuido_por,
            'tecnicoAtribuidoEm', to_char(NEW.tecnico_atribuido_em AT TIME ZONE 'UTC',
              'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      ) THEN
        RAISE EXCEPTION 'atribuição técnica exige auditoria do antes e depois'
            USING ERRCODE = '23514';
      END IF;
      RETURN NULL;
    END IF;

    IF NEW.situacao IS NOT DISTINCT FROM OLD.situacao THEN RETURN NULL; END IF;
    IF NEW.situacao = 'EM_DIAGNOSTICO' THEN
      acao_esperada := 'INICIAR_DIAGNOSTICO_OS';
      entidade_esperada := 'ORDEM_SERVICO_TECNICO';
      entidade_id_esperada := NEW.id;
      situacao_antes := OLD.situacao::TEXT;
      payload_depois := '{"situacao":"EM_DIAGNOSTICO"}'::JSONB;
    ELSIF NEW.situacao = 'EM_EXECUCAO' AND OLD.situacao = 'AUTORIZADA' THEN
      acao_esperada := 'INICIAR_EXECUCAO_OS';
      entidade_esperada := 'ORDEM_SERVICO_TECNICO';
      entidade_id_esperada := NEW.id;
      situacao_antes := OLD.situacao::TEXT;
      SELECT jsonb_build_object('situacao', 'EM_EXECUCAO',
        'proposta', jsonb_build_object('numeroVersao', max(numero_versao)))
        INTO payload_depois
      FROM public.ordens_servico_propostas
      WHERE os_id = NEW.id AND situacao = 'AUTORIZADA';
    ELSIF NEW.situacao IN ('EM_TERCEIRO', 'EM_EXECUCAO') THEN
      situacao_antes := OLD.situacao::TEXT;
      SELECT e.* INTO evento FROM public.ordens_servico_custodia_terceiros e
      WHERE e.os_id = NEW.id AND e.xmin::TEXT = xid_atual
        AND ((NEW.situacao = 'EM_TERCEIRO' AND e.tipo = 'SAIDA_TERCEIRO')
          OR (NEW.situacao = 'EM_EXECUCAO' AND e.tipo = 'RETORNO_FILIAL'));
      IF NOT FOUND THEN
        RAISE EXCEPTION 'transição terceirizada exige evento de custódia'
            USING ERRCODE = '23514';
      END IF;
      acao_esperada := CASE WHEN evento.tipo = 'SAIDA_TERCEIRO'
        THEN 'REGISTRAR_SAIDA_TERCEIRO_OS' ELSE 'REGISTRAR_RETORNO_TERCEIRO_OS' END;
      entidade_esperada := 'ORDEM_SERVICO_CUSTODIA';
      entidade_id_esperada := evento.id;
      SELECT tipo::TEXT INTO custodia_anterior FROM (
        SELECT c.id, c.tipo, c.ocorrido_em
        FROM public.ordens_servico_custodia_eventos c WHERE c.os_id = NEW.id
        UNION ALL
        SELECT e.id, e.tipo, e.ocorrido_em
        FROM public.ordens_servico_custodia_terceiros e
        WHERE e.os_id = NEW.id AND e.id <> evento.id
      ) historico ORDER BY ocorrido_em DESC, id DESC LIMIT 1;
      payload_depois := jsonb_build_object(
        'situacao', NEW.situacao::TEXT,
        'evento', jsonb_build_object(
          'id', evento.id,
          'tipo', evento.tipo::TEXT,
          'ocorridoEm', to_char(evento.ocorrido_em AT TIME ZONE 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'responsavelUsuarioId', evento.responsavel_usuario_id));
    ELSE
      RETURN NULL;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.eventos_auditoria a
      WHERE a.entidade = entidade_esperada
        AND a.entidade_id = entidade_id_esperada AND a.acao = acao_esperada
        AND a.xmin::TEXT = xid_atual
        AND a.ator_usuario_id = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
        AND a.empresa_id = NEW.empresa_id AND a.filial_id = NEW.filial_id
        AND a.escopo = 'OPERACIONAL' AND a.resultado = 'SUCESSO'
        AND a.antes = CASE
          WHEN acao_esperada IN ('REGISTRAR_SAIDA_TERCEIRO_OS',
                                 'REGISTRAR_RETORNO_TERCEIRO_OS')
          THEN jsonb_build_object('situacao', situacao_antes,
            'custodiaAnterior', custodia_anterior)
          ELSE jsonb_build_object('situacao', situacao_antes)
        END
        AND a.depois IS NOT DISTINCT FROM payload_depois
    ) THEN
      RAISE EXCEPTION 'transição técnica exige auditoria na mesma transação'
          USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_exigir_mutacao_tecnica_auditada() FROM PUBLIC, korus_runtime;
CREATE CONSTRAINT TRIGGER os_tecnico_mutacao_auditada
AFTER UPDATE ON public.ordens_servico
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.korus_os_exigir_mutacao_tecnica_auditada();
CREATE CONSTRAINT TRIGGER os_custodia_terceiros_auditada
AFTER INSERT ON public.ordens_servico_custodia_terceiros
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.korus_os_exigir_mutacao_tecnica_auditada();
CREATE CONSTRAINT TRIGGER os_auditoria_tecnica_integridade
AFTER INSERT ON public.eventos_auditoria
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.korus_os_exigir_mutacao_tecnica_auditada();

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
    IF NEW.situacao IS NOT DISTINCT FROM OLD.situacao
       OR NEW.situacao IN ('EM_DIAGNOSTICO', 'EM_TERCEIRO', 'EM_EXECUCAO') THEN
      RETURN NULL;
    END IF;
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

COMMIT;
