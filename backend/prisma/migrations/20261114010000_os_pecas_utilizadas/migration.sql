BEGIN;

-- O vinculo do uso da peca referencia o movimento de estoque na mesma
-- empresa/filial. A PK de movimentos_estoque ja garante id unico; a chave
-- composta permite a FK composta sem alterar o significado do id.
ALTER TABLE public.movimentos_estoque
    ADD CONSTRAINT movimentos_estoque_id_empresa_filial_key
    UNIQUE (id, empresa_id, filial_id);

CREATE TABLE public.ordens_servico_pecas_utilizadas (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    os_id UUID NOT NULL,
    proposta_id UUID NOT NULL,
    numero_versao INTEGER NOT NULL CHECK (numero_versao > 0),
    produto_id UUID NOT NULL,
    local_id UUID NOT NULL,
    quantidade INTEGER NOT NULL CHECK (quantidade > 0 AND quantidade <= 2147483647),
    unidades_ids UUID[] NOT NULL DEFAULT '{}',
    movimento_estoque_id UUID NOT NULL,
    chave_idempotencia UUID NOT NULL,
    hash_conteudo CHAR(64) NOT NULL
        CHECK (hash_conteudo ~ '^[0-9a-f]{64}$'),
    ator_usuario_id UUID NOT NULL,
    ocorrido_em TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT os_pecas_empresa_fkey
        FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT os_pecas_filial_fkey
        FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT os_pecas_os_fkey
        FOREIGN KEY (os_id, empresa_id, filial_id)
        REFERENCES public.ordens_servico(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT os_pecas_proposta_fkey
        FOREIGN KEY (proposta_id, empresa_id, filial_id, os_id, numero_versao)
        REFERENCES public.ordens_servico_propostas
            (id, empresa_id, filial_id, os_id, numero_versao)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT os_pecas_produto_fkey
        FOREIGN KEY (produto_id, empresa_id, filial_id)
        REFERENCES public.produtos(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT os_pecas_local_fkey
        FOREIGN KEY (local_id, empresa_id, filial_id)
        REFERENCES public.locais_estoque(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT os_pecas_movimento_fkey
        FOREIGN KEY (movimento_estoque_id, empresa_id, filial_id)
        REFERENCES public.movimentos_estoque(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT os_pecas_ator_fkey
        FOREIGN KEY (ator_usuario_id)
        REFERENCES public.usuarios(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT os_pecas_empresa_chave_key
        UNIQUE (empresa_id, chave_idempotencia),
    CONSTRAINT os_pecas_movimento_empresa_filial_key
        UNIQUE (movimento_estoque_id, empresa_id, filial_id),
    CONSTRAINT os_pecas_id_empresa_filial_key
        UNIQUE (id, empresa_id, filial_id)
);

CREATE INDEX os_pecas_os_idx
    ON public.ordens_servico_pecas_utilizadas
        (empresa_id, filial_id, os_id, ocorrido_em, id);
CREATE INDEX os_pecas_produto_idx
    ON public.ordens_servico_pecas_utilizadas
        (empresa_id, filial_id, produto_id, ocorrido_em, id);

ALTER TABLE public.ordens_servico_pecas_utilizadas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordens_servico_pecas_utilizadas FORCE ROW LEVEL SECURITY;

CREATE POLICY os_pecas_migrator ON public.ordens_servico_pecas_utilizadas
    TO korus_migrator USING (true) WITH CHECK (true);

CREATE POLICY os_pecas_select ON public.ordens_servico_pecas_utilizadas
    FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

-- A S04-10 ainda nao existe. Ate a atribuicao tecnica entrar, somente o
-- Administrador da filial ativa pode consumir peca. O tecnico atribuido
-- sera habilitado explicitamente pela issue que criar o vinculo.
CREATE POLICY os_pecas_insert ON public.ordens_servico_pecas_utilizadas
    FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND EXISTS (
            SELECT 1 FROM public.ordens_servico os
            WHERE os.id = ordens_servico_pecas_utilizadas.os_id
              AND os.empresa_id = ordens_servico_pecas_utilizadas.empresa_id
              AND os.filial_id = ordens_servico_pecas_utilizadas.filial_id
              AND os.situacao = 'EM_EXECUCAO'
        )
        AND EXISTS (
            SELECT 1 FROM public.ordens_servico_propostas p
            WHERE p.id = ordens_servico_pecas_utilizadas.proposta_id
              AND p.empresa_id = ordens_servico_pecas_utilizadas.empresa_id
              AND p.filial_id = ordens_servico_pecas_utilizadas.filial_id
              AND p.os_id = ordens_servico_pecas_utilizadas.os_id
              AND p.numero_versao = ordens_servico_pecas_utilizadas.numero_versao
              AND p.situacao = 'AUTORIZADA'
        )
    );

REVOKE ALL ON public.ordens_servico_pecas_utilizadas
    FROM PUBLIC, korus_runtime;
GRANT SELECT, INSERT ON public.ordens_servico_pecas_utilizadas
    TO korus_runtime;

-- Mesma reserva de chave dos demais comandos de OS.
CREATE TRIGGER os_pecas_chave
    BEFORE INSERT ON public.ordens_servico_pecas_utilizadas
    FOR EACH ROW EXECUTE FUNCTION public.korus_reservar_chave_os();

-- O uso da peca e o movimento de saida precisam ter sido criados na mesma
-- transacao e com o mesmo conteudo, sem aceitar movimento antigo reaproveitado.
CREATE FUNCTION public.korus_os_peca_conferir_commit_runtime()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
DECLARE
    v_mov public.movimentos_estoque%ROWTYPE;
    v_os public.ordens_servico%ROWTYPE;
    v_prop public.ordens_servico_propostas%ROWTYPE;
    v_aud public.eventos_auditoria%ROWTYPE;
    v_mov_xmin TEXT;
    v_aud_xmin TEXT;
    xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
BEGIN
    IF session_user <> 'korus_runtime' THEN
        RETURN NULL;
    END IF;

    SELECT * INTO v_mov FROM public.movimentos_estoque
        WHERE id = NEW.movimento_estoque_id;
    SELECT xmin::TEXT INTO v_mov_xmin FROM public.movimentos_estoque
        WHERE id = NEW.movimento_estoque_id;
    IF v_mov.id IS NULL THEN
        RAISE EXCEPTION 'movimento de estoque ausente'
            USING ERRCODE = '23514';
    END IF;
    IF v_mov.empresa_id <> NEW.empresa_id
       OR v_mov.filial_id <> NEW.filial_id THEN
        RAISE EXCEPTION 'movimento de estoque de outro escopo'
            USING ERRCODE = '23514';
    END IF;
    IF v_mov.tipo <> 'SAIDA' OR v_mov.sentido <> 'REDUCAO'
       OR v_mov.classificacao <> 'PROPRIO_LOJA' THEN
        RAISE EXCEPTION 'movimento de estoque com tipo ou classificacao invalida'
            USING ERRCODE = '23514';
    END IF;
    IF v_mov.produto_id <> NEW.produto_id
       OR v_mov.local_id IS DISTINCT FROM NEW.local_id
       OR v_mov.quantidade <> NEW.quantidade
       OR v_mov.unidades_ids IS DISTINCT FROM NEW.unidades_ids THEN
        RAISE EXCEPTION 'movimento de estoque com produto, local ou quantidade divergente'
            USING ERRCODE = '23514';
    END IF;
    IF v_mov.operacao_vinculada_id IS DISTINCT FROM NEW.os_id
       OR v_mov.chave_idempotencia <> NEW.chave_idempotencia
       OR v_mov.ator_usuario_id <> NEW.ator_usuario_id THEN
        RAISE EXCEPTION 'movimento de estoque sem vinculo ou autoria do uso'
            USING ERRCODE = '23514';
    END IF;
    IF v_mov.ocorrido_em IS DISTINCT FROM NEW.ocorrido_em THEN
        RAISE EXCEPTION 'movimento ocorrido_em % vs %', v_mov.ocorrido_em, NEW.ocorrido_em
            USING ERRCODE = '23514';
    END IF;
    IF v_mov_xmin IS DISTINCT FROM xid_atual THEN
        RAISE EXCEPTION 'movimento de estoque fora da transacao do uso'
            USING ERRCODE = '23514';
    END IF;

    SELECT * INTO v_os FROM public.ordens_servico WHERE id = NEW.os_id;
    IF v_os.id IS NULL
       OR v_os.empresa_id <> NEW.empresa_id
       OR v_os.filial_id <> NEW.filial_id
       OR v_os.situacao <> 'EM_EXECUCAO' THEN
        RAISE EXCEPTION 'OS nao esta em execucao para consumir peca'
            USING ERRCODE = '23514';
    END IF;

    SELECT * INTO v_prop FROM public.ordens_servico_propostas
        WHERE id = NEW.proposta_id;
    IF v_prop.id IS NULL
       OR v_prop.empresa_id <> NEW.empresa_id
       OR v_prop.filial_id <> NEW.filial_id
       OR v_prop.os_id <> NEW.os_id
       OR v_prop.numero_versao <> NEW.numero_versao
       OR v_prop.situacao <> 'AUTORIZADA'
       OR v_prop.numero_versao <> (
           SELECT max(p.numero_versao)
           FROM public.ordens_servico_propostas p
           WHERE p.os_id = NEW.os_id
       ) THEN
        RAISE EXCEPTION 'versao autorizada incompativel com o uso da peca'
            USING ERRCODE = '23514';
    END IF;

    SELECT * INTO v_aud FROM public.eventos_auditoria
        WHERE entidade = 'ORDEM_SERVICO_PECA'
          AND entidade_id = NEW.id
          AND acao = 'CONSUMIR_PECA_OS'
          AND empresa_id = NEW.empresa_id
          AND filial_id = NEW.filial_id;
    SELECT xmin::TEXT INTO v_aud_xmin FROM public.eventos_auditoria
        WHERE entidade = 'ORDEM_SERVICO_PECA'
          AND entidade_id = NEW.id
          AND acao = 'CONSUMIR_PECA_OS'
          AND empresa_id = NEW.empresa_id
          AND filial_id = NEW.filial_id;
    IF v_aud.id IS NULL
       OR v_aud.ator_tipo <> 'USUARIO'
       OR v_aud.ator_usuario_id IS DISTINCT FROM NEW.ator_usuario_id
       OR v_aud.ator_identificador_tecnico IS NOT NULL
       OR v_aud.resultado <> 'SUCESSO'
       OR v_aud.escopo <> 'OPERACIONAL'
       OR v_aud.antes IS DISTINCT FROM '{}'::JSONB
       OR v_aud.depois IS DISTINCT FROM jsonb_build_object(
           'osId', NEW.os_id,
           'propostaId', NEW.proposta_id,
           'numeroVersao', NEW.numero_versao,
           'produtoId', NEW.produto_id,
           'localId', NEW.local_id,
           'quantidade', NEW.quantidade,
           'unidadesIds', to_jsonb(NEW.unidades_ids),
           'movimentoEstoqueId', NEW.movimento_estoque_id
       )
       OR v_aud_xmin IS DISTINCT FROM xid_atual THEN
        RAISE EXCEPTION 'auditoria do uso da peca ausente ou incompativel'
            USING ERRCODE = '23514';
    END IF;

    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.korus_os_peca_conferir_commit_runtime()
    FROM PUBLIC, korus_runtime;
CREATE CONSTRAINT TRIGGER os_pecas_commit
    AFTER INSERT ON public.ordens_servico_pecas_utilizadas
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION public.korus_os_peca_conferir_commit_runtime();

-- A conferencia inversa impede auditoria avulsa do consumo sem o registro
-- imutavel correspondente.
CREATE FUNCTION public.korus_os_peca_auditoria_commit_runtime()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
DECLARE
    v_uso public.ordens_servico_pecas_utilizadas%ROWTYPE;
    v_uso_xmin TEXT;
    xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
BEGIN
    IF session_user <> 'korus_runtime' THEN
        RETURN NULL;
    END IF;
    IF NEW.entidade <> 'ORDEM_SERVICO_PECA' THEN
        RETURN NULL;
    END IF;
    IF NEW.acao <> 'CONSUMIR_PECA_OS' THEN
        RAISE EXCEPTION 'acao de auditoria de peca nao suportada'
            USING ERRCODE = '23514';
    END IF;

    SELECT * INTO v_uso FROM public.ordens_servico_pecas_utilizadas
        WHERE id = NEW.entidade_id;
    SELECT xmin::TEXT INTO v_uso_xmin FROM public.ordens_servico_pecas_utilizadas
        WHERE id = NEW.entidade_id;
    IF v_uso.id IS NULL
       OR v_uso.empresa_id IS DISTINCT FROM NEW.empresa_id
       OR v_uso.filial_id IS DISTINCT FROM NEW.filial_id
       OR v_uso.ator_usuario_id IS DISTINCT FROM NEW.ator_usuario_id
       OR v_uso_xmin IS DISTINCT FROM xid_atual THEN
        RAISE EXCEPTION 'auditoria de peca exige registro na mesma transacao'
            USING ERRCODE = '23514';
    END IF;

    IF NEW.ator_tipo <> 'USUARIO'
       OR NEW.ator_identificador_tecnico IS NOT NULL
       OR NEW.resultado <> 'SUCESSO'
       OR NEW.escopo <> 'OPERACIONAL'
       OR NEW.antes IS DISTINCT FROM '{}'::JSONB
       OR NEW.depois IS DISTINCT FROM jsonb_build_object(
           'osId', v_uso.os_id,
           'propostaId', v_uso.proposta_id,
           'numeroVersao', v_uso.numero_versao,
           'produtoId', v_uso.produto_id,
           'localId', v_uso.local_id,
           'quantidade', v_uso.quantidade,
           'unidadesIds', to_jsonb(v_uso.unidades_ids),
           'movimentoEstoqueId', v_uso.movimento_estoque_id
       ) THEN
        RAISE EXCEPTION 'auditoria de peca incompativel com o registro'
            USING ERRCODE = '23514';
    END IF;

    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.korus_os_peca_auditoria_commit_runtime()
    FROM PUBLIC, korus_runtime;
CREATE CONSTRAINT TRIGGER os_pecas_auditoria_commit
    AFTER INSERT ON public.eventos_auditoria
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
    WHEN (NEW.entidade = 'ORDEM_SERVICO_PECA')
    EXECUTE FUNCTION public.korus_os_peca_auditoria_commit_runtime();

COMMIT;
