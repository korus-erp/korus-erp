BEGIN;

CREATE TYPE public.estoque_classificacao AS ENUM (
    'PROPRIO_LOJA',
    'PROPRIO_TERCEIRO'
);

CREATE TYPE public.movimento_estoque_tipo AS ENUM (
    'ENTRADA',
    'SAIDA',
    'AJUSTE'
);

CREATE TYPE public.movimento_estoque_sentido AS ENUM (
    'AUMENTO',
    'REDUCAO'
);

CREATE TABLE public.saldos_estoque (
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    produto_id UUID NOT NULL,
    classificacao public.estoque_classificacao NOT NULL,
    quantidade_disponivel INTEGER NOT NULL DEFAULT 0
        CHECK (quantidade_disponivel >= 0),
    quantidade_reservada INTEGER NOT NULL DEFAULT 0
        CHECK (quantidade_reservada >= 0),
    quantidade_em_transito INTEGER NOT NULL DEFAULT 0
        CHECK (quantidade_em_transito >= 0),
    atualizado_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT saldos_estoque_pkey
        PRIMARY KEY (empresa_id, filial_id, produto_id, classificacao),
    CONSTRAINT saldos_estoque_empresa_id_fkey
        FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT saldos_estoque_filial_fkey
        FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT saldos_estoque_produto_fkey
        FOREIGN KEY (produto_id, empresa_id, filial_id)
        REFERENCES public.produtos(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX saldos_estoque_empresa_filial_classificacao_produto_idx
    ON public.saldos_estoque (empresa_id, filial_id, classificacao, produto_id);

CREATE TABLE public.movimentos_estoque (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    produto_id UUID NOT NULL,
    classificacao public.estoque_classificacao NOT NULL,
    tipo public.movimento_estoque_tipo NOT NULL,
    sentido public.movimento_estoque_sentido NOT NULL,
    quantidade INTEGER NOT NULL CHECK (quantidade > 0),
    custo_unitario NUMERIC(11, 2)
        CHECK (custo_unitario IS NULL OR custo_unitario >= 0),
    origem TEXT
        CHECK (origem IS NULL OR (char_length(origem) <= 200 AND btrim(origem) <> '')),
    destino TEXT
        CHECK (destino IS NULL OR (char_length(destino) <= 200 AND btrim(destino) <> '')),
    justificativa TEXT
        CHECK (justificativa IS NULL OR (char_length(justificativa) <= 500 AND btrim(justificativa) <> '')),
    observacao TEXT
        CHECK (observacao IS NULL OR (char_length(observacao) <= 1000 AND btrim(observacao) <> '')),
    operacao_vinculada_id UUID,
    chave_idempotencia UUID NOT NULL,
    hash_conteudo CHAR(64) NOT NULL
        CHECK (hash_conteudo ~ '^[0-9a-f]{64}$'),
    disponivel_anterior INTEGER NOT NULL CHECK (disponivel_anterior >= 0),
    disponivel_posterior INTEGER NOT NULL CHECK (disponivel_posterior >= 0),
    ator_usuario_id UUID NOT NULL,
    ocorrido_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT movimentos_estoque_empresa_id_chave_idempotencia_key
        UNIQUE (empresa_id, chave_idempotencia),
    CONSTRAINT movimentos_estoque_empresa_id_fkey
        FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT movimentos_estoque_filial_fkey
        FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT movimentos_estoque_produto_fkey
        FOREIGN KEY (produto_id, empresa_id, filial_id)
        REFERENCES public.produtos(id, empresa_id, filial_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT movimentos_estoque_ator_usuario_id_fkey
        FOREIGN KEY (ator_usuario_id) REFERENCES public.usuarios(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT movimentos_estoque_tipo_sentido_check CHECK (
        (tipo = 'ENTRADA'
            AND sentido = 'AUMENTO'
            AND disponivel_posterior = disponivel_anterior + quantidade)
        OR (tipo = 'SAIDA'
            AND sentido = 'REDUCAO'
            AND disponivel_posterior = disponivel_anterior - quantidade)
        OR (tipo = 'AJUSTE' AND (
            (sentido = 'AUMENTO'
                AND disponivel_posterior = disponivel_anterior + quantidade)
            OR (sentido = 'REDUCAO'
                AND disponivel_posterior = disponivel_anterior - quantidade)
        ))
    ),
    CONSTRAINT movimentos_estoque_ajuste_justificativa_check
        CHECK (tipo <> 'AJUSTE' OR justificativa IS NOT NULL),
    CONSTRAINT movimentos_estoque_custo_check
        CHECK (custo_unitario IS NULL OR sentido = 'AUMENTO'),
    CONSTRAINT movimentos_estoque_origem_destino_check CHECK (
        (tipo = 'ENTRADA' AND origem IS NOT NULL AND destino IS NULL)
        OR (tipo = 'SAIDA' AND destino IS NOT NULL AND origem IS NULL)
        OR (tipo = 'AJUSTE')
    )
);

CREATE INDEX movimentos_estoque_empresa_id_filial_id_ocorrido_em_id_idx
    ON public.movimentos_estoque (empresa_id, filial_id, ocorrido_em, id);
CREATE INDEX movimentos_estoque_empresa_filial_produto_ocorrido_idx
    ON public.movimentos_estoque (empresa_id, filial_id, produto_id, ocorrido_em, id);

ALTER TABLE public.saldos_estoque ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saldos_estoque FORCE ROW LEVEL SECURITY;
ALTER TABLE public.movimentos_estoque ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movimentos_estoque FORCE ROW LEVEL SECURITY;

CREATE POLICY saldos_estoque_migrator ON public.saldos_estoque TO korus_migrator
    USING (true) WITH CHECK (true);
CREATE POLICY movimentos_estoque_migrator ON public.movimentos_estoque TO korus_migrator
    USING (true) WITH CHECK (true);

CREATE POLICY saldos_estoque_select ON public.saldos_estoque FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY saldos_estoque_insert ON public.saldos_estoque FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY saldos_estoque_update ON public.saldos_estoque FOR UPDATE TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    )
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE POLICY movimentos_estoque_select ON public.movimentos_estoque FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY movimentos_estoque_insert ON public.movimentos_estoque FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

REVOKE ALL ON public.saldos_estoque, public.movimentos_estoque
    FROM PUBLIC, korus_runtime;
GRANT SELECT, INSERT, UPDATE ON public.saldos_estoque TO korus_runtime;
GRANT SELECT, INSERT ON public.movimentos_estoque TO korus_runtime;

COMMIT;
