BEGIN;

CREATE TABLE public.ordens_servico_pecas_estornos (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    os_id UUID NOT NULL,
    uso_id UUID NOT NULL,
    movimento_saida_id UUID NOT NULL,
    quantidade INTEGER NOT NULL CHECK (quantidade > 0),
    unidades_ids UUID[] NOT NULL DEFAULT '{}',
    motivo TEXT NOT NULL CHECK (char_length(motivo) BETWEEN 1 AND 500 AND motivo = btrim(motivo)),
    chave_idempotencia UUID NOT NULL,
    hash_conteudo CHAR(64) NOT NULL CHECK (hash_conteudo ~ '^[0-9a-f]{64}$'),
    ator_usuario_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE RESTRICT,
    ocorrido_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT os_pecas_estornos_os_fkey FOREIGN KEY (os_id, empresa_id, filial_id)
        REFERENCES public.ordens_servico(id, empresa_id, filial_id) ON DELETE RESTRICT,
    CONSTRAINT os_pecas_estornos_uso_fkey FOREIGN KEY (uso_id, empresa_id, filial_id)
        REFERENCES public.ordens_servico_pecas_utilizadas(id, empresa_id, filial_id) ON DELETE RESTRICT,
    CONSTRAINT os_pecas_estornos_movimento_fkey FOREIGN KEY (movimento_saida_id, empresa_id, filial_id)
        REFERENCES public.movimentos_estoque(id, empresa_id, filial_id) ON DELETE RESTRICT,
    CONSTRAINT os_pecas_estornos_chave_key UNIQUE (empresa_id, chave_idempotencia),
    CONSTRAINT os_pecas_estornos_id_escopo_key UNIQUE (id, empresa_id, filial_id),
    CONSTRAINT os_pecas_estornos_id_escopo_uso_key UNIQUE (id, empresa_id, filial_id, uso_id)
);
CREATE INDEX os_pecas_estornos_uso_idx ON public.ordens_servico_pecas_estornos
    (empresa_id, filial_id, uso_id, ocorrido_em, id);

CREATE TABLE public.ordens_servico_pecas_conferencias (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    os_id UUID NOT NULL,
    uso_id UUID NOT NULL,
    estorno_id UUID NOT NULL,
    condicao TEXT NOT NULL CHECK (condicao IN ('APTA', 'INAPTA')),
    quantidade INTEGER NOT NULL CHECK (quantidade > 0),
    unidades_ids UUID[] NOT NULL DEFAULT '{}',
    local_id UUID,
    movimento_entrada_id UUID,
    observacao TEXT CHECK (observacao IS NULL OR
        (char_length(observacao) BETWEEN 1 AND 500 AND observacao = btrim(observacao))),
    chave_idempotencia UUID NOT NULL,
    hash_conteudo CHAR(64) NOT NULL CHECK (hash_conteudo ~ '^[0-9a-f]{64}$'),
    ator_usuario_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE RESTRICT,
    ocorrido_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT os_pecas_conferencias_destino_check CHECK (
        (condicao = 'APTA' AND local_id IS NOT NULL AND movimento_entrada_id IS NOT NULL)
        OR (condicao = 'INAPTA' AND local_id IS NULL AND movimento_entrada_id IS NULL
            AND observacao IS NOT NULL)
    ),
    CONSTRAINT os_pecas_conferencias_os_fkey FOREIGN KEY (os_id, empresa_id, filial_id)
        REFERENCES public.ordens_servico(id, empresa_id, filial_id) ON DELETE RESTRICT,
    CONSTRAINT os_pecas_conferencias_estorno_fkey FOREIGN KEY (estorno_id, empresa_id, filial_id, uso_id)
        REFERENCES public.ordens_servico_pecas_estornos(id, empresa_id, filial_id, uso_id) ON DELETE RESTRICT,
    CONSTRAINT os_pecas_conferencias_local_fkey FOREIGN KEY (local_id, empresa_id, filial_id)
        REFERENCES public.locais_estoque(id, empresa_id, filial_id) ON DELETE RESTRICT,
    CONSTRAINT os_pecas_conferencias_movimento_fkey FOREIGN KEY (movimento_entrada_id, empresa_id, filial_id)
        REFERENCES public.movimentos_estoque(id, empresa_id, filial_id) ON DELETE RESTRICT,
    CONSTRAINT os_pecas_conferencias_chave_key UNIQUE (empresa_id, chave_idempotencia),
    CONSTRAINT os_pecas_conferencias_movimento_key UNIQUE (movimento_entrada_id),
    CONSTRAINT os_pecas_conferencias_id_escopo_key UNIQUE (id, empresa_id, filial_id)
);
CREATE INDEX os_pecas_conferencias_estorno_idx ON public.ordens_servico_pecas_conferencias
    (empresa_id, filial_id, estorno_id, ocorrido_em, id);

ALTER TABLE public.ordens_servico_pecas_estornos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_pecas_estornos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_pecas_conferencias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_pecas_conferencias FORCE ROW LEVEL SECURITY;

CREATE POLICY os_pecas_estornos_migrator ON public.ordens_servico_pecas_estornos
    TO korus_migrator USING (true) WITH CHECK (true);
CREATE POLICY os_pecas_conferencias_migrator ON public.ordens_servico_pecas_conferencias
    TO korus_migrator USING (true) WITH CHECK (true);

CREATE POLICY os_pecas_estornos_select ON public.ordens_servico_pecas_estornos
    FOR SELECT TO korus_runtime USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY os_pecas_conferencias_select ON public.ordens_servico_pecas_conferencias
    FOR SELECT TO korus_runtime USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY os_pecas_estornos_insert ON public.ordens_servico_pecas_estornos
    FOR INSERT TO korus_runtime WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY os_pecas_conferencias_insert ON public.ordens_servico_pecas_conferencias
    FOR INSERT TO korus_runtime WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

REVOKE ALL ON public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_conferencias
    FROM PUBLIC, korus_runtime;
GRANT SELECT, INSERT ON public.ordens_servico_pecas_estornos, public.ordens_servico_pecas_conferencias
    TO korus_runtime;

CREATE TRIGGER os_pecas_estornos_chave BEFORE INSERT ON public.ordens_servico_pecas_estornos
    FOR EACH ROW EXECUTE FUNCTION public.korus_reservar_chave_os();
CREATE TRIGGER os_pecas_conferencias_chave BEFORE INSERT ON public.ordens_servico_pecas_conferencias
    FOR EACH ROW EXECUTE FUNCTION public.korus_reservar_chave_os();

-- O lock da OS serializa correção e mudança de estado. O lock do uso/estorno
-- serializa quantidades e unidades antes da inserção, inclusive para SQL runtime.
CREATE FUNCTION public.korus_os_peca_validar_estorno_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    v_os public.ordens_servico%ROWTYPE;
    v_uso public.ordens_servico_pecas_utilizadas%ROWTYPE;
    v_total BIGINT;
    v_unidades UUID[];
BEGIN
    IF session_user <> 'korus_runtime' THEN RETURN NEW; END IF;
    SELECT * INTO v_os FROM public.ordens_servico WHERE id = NEW.os_id FOR UPDATE;
    SELECT * INTO v_uso FROM public.ordens_servico_pecas_utilizadas WHERE id = NEW.uso_id FOR UPDATE;
    IF v_os.id IS NULL OR v_os.empresa_id <> NEW.empresa_id OR v_os.filial_id <> NEW.filial_id
       OR v_os.situacao IN ('PRONTA_PARA_RETIRADA', 'ENCERRADA')
       OR v_uso.id IS NULL OR v_uso.empresa_id <> NEW.empresa_id
       OR v_uso.filial_id <> NEW.filial_id OR v_uso.os_id <> NEW.os_id
       OR v_uso.movimento_estoque_id <> NEW.movimento_saida_id THEN
        RAISE EXCEPTION 'estorno de peca fora do escopo ou da situacao permitida' USING ERRCODE = '23514';
    END IF;
    SELECT coalesce(array_agg(DISTINCT u), '{}'::UUID[])
      INTO v_unidades
      FROM public.ordens_servico_pecas_estornos e
      CROSS JOIN LATERAL unnest(e.unidades_ids) AS u
      WHERE e.uso_id = NEW.uso_id;
    SELECT coalesce(sum(quantidade), 0) INTO v_total
      FROM public.ordens_servico_pecas_estornos WHERE uso_id = NEW.uso_id;
    IF v_total + NEW.quantidade > v_uso.quantidade THEN
        RAISE EXCEPTION 'quantidade estornada excede o uso' USING ERRCODE = '23514';
    END IF;
    IF cardinality(v_uso.unidades_ids) = 0 THEN
        IF cardinality(NEW.unidades_ids) <> 0 THEN
            RAISE EXCEPTION 'unidades nao se aplicam ao produto' USING ERRCODE = '23514';
        END IF;
    ELSE
        IF cardinality(NEW.unidades_ids) <> NEW.quantidade
           OR (SELECT count(DISTINCT id) FROM unnest(NEW.unidades_ids) AS id) <> NEW.quantidade
           OR NOT NEW.unidades_ids <@ v_uso.unidades_ids
           OR NEW.unidades_ids && v_unidades THEN
            RAISE EXCEPTION 'unidades do estorno invalidas ou repetidas' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_peca_validar_estorno_runtime() FROM PUBLIC, korus_runtime;
CREATE TRIGGER os_pecas_estornos_validar BEFORE INSERT ON public.ordens_servico_pecas_estornos
    FOR EACH ROW EXECUTE FUNCTION public.korus_os_peca_validar_estorno_runtime();

CREATE FUNCTION public.korus_os_peca_validar_conferencia_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    v_estorno public.ordens_servico_pecas_estornos%ROWTYPE;
    v_uso public.ordens_servico_pecas_utilizadas%ROWTYPE;
    v_mov public.movimentos_estoque%ROWTYPE;
    v_mov_xmin TEXT;
    v_total BIGINT;
    v_unidades UUID[];
BEGIN
    IF session_user <> 'korus_runtime' THEN RETURN NEW; END IF;
    SELECT * INTO v_estorno FROM public.ordens_servico_pecas_estornos WHERE id = NEW.estorno_id FOR UPDATE;
    IF v_estorno.id IS NULL OR v_estorno.empresa_id <> NEW.empresa_id
       OR v_estorno.filial_id <> NEW.filial_id OR v_estorno.os_id <> NEW.os_id
       OR v_estorno.uso_id <> NEW.uso_id THEN
        RAISE EXCEPTION 'estorno da conferencia indisponivel' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO v_uso FROM public.ordens_servico_pecas_utilizadas WHERE id = NEW.uso_id;
    SELECT coalesce(sum(quantidade), 0) INTO v_total
      FROM public.ordens_servico_pecas_conferencias WHERE estorno_id = NEW.estorno_id;
    IF v_total + NEW.quantidade > v_estorno.quantidade THEN
        RAISE EXCEPTION 'conferencia excede estorno' USING ERRCODE = '23514';
    END IF;
    SELECT coalesce(array_agg(DISTINCT u), '{}'::UUID[]) INTO v_unidades
      FROM public.ordens_servico_pecas_conferencias c
      CROSS JOIN LATERAL unnest(c.unidades_ids) AS u
      WHERE c.estorno_id = NEW.estorno_id;
    IF cardinality(v_estorno.unidades_ids) = 0 THEN
        IF cardinality(NEW.unidades_ids) <> 0 THEN
            RAISE EXCEPTION 'unidades nao se aplicam a conferencia' USING ERRCODE = '23514';
        END IF;
    ELSE
        IF cardinality(NEW.unidades_ids) <> NEW.quantidade
           OR (SELECT count(DISTINCT id) FROM unnest(NEW.unidades_ids) AS id) <> NEW.quantidade
           OR NOT NEW.unidades_ids <@ v_estorno.unidades_ids
           OR NEW.unidades_ids && v_unidades THEN
            RAISE EXCEPTION 'unidades da conferencia invalidas ou repetidas' USING ERRCODE = '23514';
        END IF;
    END IF;
    IF NEW.condicao = 'APTA' THEN
        SELECT * INTO v_mov FROM public.movimentos_estoque WHERE id = NEW.movimento_entrada_id;
        SELECT xmin::TEXT INTO v_mov_xmin FROM public.movimentos_estoque WHERE id = NEW.movimento_entrada_id;
        IF v_mov.id IS NULL OR v_mov.empresa_id <> NEW.empresa_id
           OR v_mov.filial_id <> NEW.filial_id OR v_mov.produto_id <> v_uso.produto_id
           OR v_mov.tipo <> 'ENTRADA' OR v_mov.sentido <> 'AUMENTO'
           OR v_mov.classificacao <> 'PROPRIO_LOJA'
           OR v_mov.local_id IS DISTINCT FROM NEW.local_id
           OR v_mov.quantidade <> NEW.quantidade OR v_mov.unidades_ids <> NEW.unidades_ids
           OR v_mov.operacao_vinculada_id IS DISTINCT FROM NEW.estorno_id
           OR v_mov.chave_idempotencia <> NEW.chave_idempotencia
           OR v_mov.ator_usuario_id <> NEW.ator_usuario_id
           OR v_mov.ocorrido_em IS DISTINCT FROM NEW.ocorrido_em
           OR v_mov_xmin IS DISTINCT FROM (txid_current() % 4294967296)::TEXT THEN
            RAISE EXCEPTION 'entrada de estoque incompativel com conferencia' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_peca_validar_conferencia_runtime() FROM PUBLIC, korus_runtime;
CREATE TRIGGER os_pecas_conferencias_validar BEFORE INSERT ON public.ordens_servico_pecas_conferencias
    FOR EACH ROW EXECUTE FUNCTION public.korus_os_peca_validar_conferencia_runtime();

-- Auditoria obrigatoria, na mesma transacao. O evento inverso nao pode ficar
-- avulso. Valores completos sao montados pelo servico sem dados do cliente.
CREATE FUNCTION public.korus_os_peca_correcao_commit_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    v_evento public.eventos_auditoria%ROWTYPE;
    v_evento_xmin TEXT;
    v_acao TEXT;
    v_entidade TEXT;
    v_depois JSONB;
BEGIN
    IF session_user <> 'korus_runtime' THEN RETURN NULL; END IF;
    IF TG_TABLE_NAME = 'ordens_servico_pecas_estornos' THEN
        v_acao := 'ESTORNAR_PECA_OS'; v_entidade := 'ORDEM_SERVICO_PECA_ESTORNO';
        v_depois := jsonb_build_object(
            'osId', NEW.os_id, 'usoId', NEW.uso_id,
            'movimentoSaidaId', NEW.movimento_saida_id,
            'quantidade', NEW.quantidade, 'unidadesIds', to_jsonb(NEW.unidades_ids));
    ELSE
        v_acao := 'CONFERIR_PECA_OS'; v_entidade := 'ORDEM_SERVICO_PECA_CONFERENCIA';
        v_depois := jsonb_build_object(
            'osId', NEW.os_id, 'usoId', NEW.uso_id,
            'estornoId', NEW.estorno_id, 'condicao', NEW.condicao,
            'quantidade', NEW.quantidade, 'unidadesIds', to_jsonb(NEW.unidades_ids),
            'localId', NEW.local_id, 'movimentoEntradaId', NEW.movimento_entrada_id);
    END IF;
    SELECT * INTO v_evento FROM public.eventos_auditoria
      WHERE entidade = v_entidade AND entidade_id = NEW.id AND acao = v_acao
        AND empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id;
    SELECT xmin::TEXT INTO v_evento_xmin FROM public.eventos_auditoria
      WHERE entidade = v_entidade AND entidade_id = NEW.id AND acao = v_acao
        AND empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id;
    IF v_evento.id IS NULL OR v_evento.ator_tipo <> 'USUARIO'
       OR v_evento.ator_usuario_id IS DISTINCT FROM NEW.ator_usuario_id
       OR v_evento.resultado <> 'SUCESSO' OR v_evento.escopo <> 'OPERACIONAL'
       OR v_evento.antes IS DISTINCT FROM '{}'::JSONB
       OR v_evento.depois IS DISTINCT FROM v_depois
       OR v_evento_xmin IS DISTINCT FROM (txid_current() % 4294967296)::TEXT THEN
        RAISE EXCEPTION 'auditoria de correcao de peca ausente ou incompatível' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_peca_correcao_commit_runtime() FROM PUBLIC, korus_runtime;
CREATE CONSTRAINT TRIGGER os_pecas_estornos_commit AFTER INSERT ON public.ordens_servico_pecas_estornos
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.korus_os_peca_correcao_commit_runtime();
CREATE CONSTRAINT TRIGGER os_pecas_conferencias_commit AFTER INSERT ON public.ordens_servico_pecas_conferencias
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.korus_os_peca_correcao_commit_runtime();

CREATE UNIQUE INDEX os_pecas_correcoes_auditoria_unica
    ON public.eventos_auditoria (entidade, entidade_id, acao)
    WHERE entidade IN ('ORDEM_SERVICO_PECA_ESTORNO', 'ORDEM_SERVICO_PECA_CONFERENCIA');

CREATE FUNCTION public.korus_os_peca_correcao_auditoria_commit_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    v_encontrado BOOLEAN;
    v_xmin TEXT;
BEGIN
    IF session_user <> 'korus_runtime' THEN RETURN NULL; END IF;
    IF NEW.entidade = 'ORDEM_SERVICO_PECA_ESTORNO' THEN
        IF NEW.acao <> 'ESTORNAR_PECA_OS' THEN
            RAISE EXCEPTION 'acao de estorno invalida' USING ERRCODE = '23514';
        END IF;
        SELECT true, xmin::TEXT INTO v_encontrado, v_xmin
          FROM public.ordens_servico_pecas_estornos WHERE id = NEW.entidade_id
            AND empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id
            AND ator_usuario_id = NEW.ator_usuario_id;
    ELSE
        IF NEW.acao <> 'CONFERIR_PECA_OS' THEN
            RAISE EXCEPTION 'acao de conferencia invalida' USING ERRCODE = '23514';
        END IF;
        SELECT true, xmin::TEXT INTO v_encontrado, v_xmin
          FROM public.ordens_servico_pecas_conferencias WHERE id = NEW.entidade_id
            AND empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id
            AND ator_usuario_id = NEW.ator_usuario_id;
    END IF;
    IF v_encontrado IS DISTINCT FROM true
       OR v_xmin IS DISTINCT FROM (txid_current() % 4294967296)::TEXT THEN
        RAISE EXCEPTION 'auditoria de correcao sem registro na mesma transacao' USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_peca_correcao_auditoria_commit_runtime() FROM PUBLIC, korus_runtime;
CREATE CONSTRAINT TRIGGER os_pecas_correcoes_auditoria_commit
    AFTER INSERT ON public.eventos_auditoria
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    WHEN (NEW.entidade IN ('ORDEM_SERVICO_PECA_ESTORNO', 'ORDEM_SERVICO_PECA_CONFERENCIA'))
    EXECUTE FUNCTION public.korus_os_peca_correcao_auditoria_commit_runtime();

COMMIT;
