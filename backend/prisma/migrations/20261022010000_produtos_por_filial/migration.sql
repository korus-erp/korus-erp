BEGIN;

CREATE TYPE public.produto_condicao AS ENUM ('NOVO', 'SEMINOVO');

CREATE TABLE public.produtos (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL,
    filial_id UUID NOT NULL,
    categoria_id UUID NOT NULL,
    nome TEXT NOT NULL CHECK (btrim(nome) <> ''),
    marca TEXT,
    modelo TEXT,
    cor TEXT,
    armazenamento TEXT,
    condicao public.produto_condicao,
    bateria TEXT CHECK (bateria IS NULL OR char_length(bateria) <= 100),
    garantia TEXT CHECK (garantia IS NULL OR char_length(garantia) <= 100),
    codigo_barras TEXT,
    preco_custo NUMERIC(11, 2) CHECK (preco_custo IS NULL OR preco_custo >= 0),
    preco_venda NUMERIC(11, 2) NOT NULL CHECK (preco_venda >= 0),
    excluido_em TIMESTAMPTZ(3),
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT produtos_empresa_id_fkey
        FOREIGN KEY (empresa_id) REFERENCES public.empresas(id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT produtos_filial_id_empresa_id_fkey
        FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT produtos_categoria_id_empresa_id_fkey
        FOREIGN KEY (categoria_id, empresa_id) REFERENCES public.categorias(id, empresa_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT produtos_id_empresa_id_filial_id_key
        UNIQUE (id, empresa_id, filial_id)
);

CREATE INDEX produtos_empresa_id_filial_id_excluido_em_nome_id_idx
    ON public.produtos (empresa_id, filial_id, excluido_em, nome, id);
CREATE INDEX produtos_empresa_id_filial_id_categoria_id_excluido_em_idx
    ON public.produtos (empresa_id, filial_id, categoria_id, excluido_em);

ALTER TABLE public.produtos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.produtos FORCE ROW LEVEL SECURITY;
CREATE POLICY produtos_migrator ON public.produtos TO korus_migrator
    USING (true) WITH CHECK (true);

CREATE POLICY produtos_select ON public.produtos FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT NULLIF(current_setting('app.current_access', true), '')) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY produtos_insert ON public.produtos FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY produtos_update ON public.produtos FOR UPDATE TO korus_runtime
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
REVOKE ALL ON public.produtos FROM PUBLIC, korus_runtime;
GRANT SELECT, INSERT, UPDATE ON public.produtos TO korus_runtime;

COMMIT;
