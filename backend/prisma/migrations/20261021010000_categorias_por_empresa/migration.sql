BEGIN;

CREATE TABLE public.categorias (
    id UUID PRIMARY KEY,
    empresa_id UUID NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    nome TEXT NOT NULL CHECK (btrim(nome) <> ''),
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT categorias_id_empresa_id_key UNIQUE (id, empresa_id)
);
CREATE INDEX categorias_empresa_id_nome_id_idx ON public.categorias(empresa_id, nome, id);

ALTER TABLE public.categorias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categorias FORCE ROW LEVEL SECURITY;
CREATE POLICY categorias_migrator ON public.categorias TO korus_migrator
    USING (true) WITH CHECK (true);

-- Unlike foundation tables, categories never accept a tenant-only context.
-- Revalidate identity, active company and active selected branch per statement.
CREATE POLICY categorias_select ON public.categorias FOR SELECT TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND (SELECT NULLIF(current_setting('app.current_access', true), '')) IN ('READ_ONLY', 'READ_WRITE')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY categorias_insert ON public.categorias FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
CREATE POLICY categorias_update ON public.categorias FOR UPDATE TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    )
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );
REVOKE ALL ON public.categorias FROM PUBLIC, korus_runtime;
GRANT SELECT, INSERT, UPDATE ON public.categorias TO korus_runtime;

-- Add only the company-wide category case; preserve existing audit policies.
CREATE POLICY eventos_auditoria_categoria_insert ON public.eventos_auditoria
    FOR INSERT TO korus_runtime WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND ator_tipo = 'USUARIO'
        AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND escopo = 'OPERACIONAL' AND filial_id IS NULL
        AND entidade = 'CATEGORIA' AND acao IN ('CRIAR_CATEGORIA', 'EDITAR_CATEGORIA')
        AND resultado = 'SUCESSO'
        AND EXISTS (SELECT 1 FROM public.categorias c WHERE c.id = eventos_auditoria.entidade_id AND c.empresa_id = eventos_auditoria.empresa_id)
    );

COMMIT;
