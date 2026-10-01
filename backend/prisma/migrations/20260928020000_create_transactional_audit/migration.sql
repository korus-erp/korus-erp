BEGIN;

CREATE TABLE public.eventos_auditoria (
    id UUID PRIMARY KEY,
    ator_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    ocorrido_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    acao TEXT NOT NULL CHECK (acao ~ '^[A-Z][A-Z0-9_]*$'),
    entidade TEXT NOT NULL CHECK (entidade ~ '^[A-Z][A-Z0-9_]*$'),
    entidade_id UUID NOT NULL,
    resultado TEXT NOT NULL CHECK (resultado ~ '^[A-Z][A-Z0-9_]*$'),
    escopo TEXT NOT NULL CHECK (escopo IN ('ADMINISTRATIVO', 'OPERACIONAL', 'COMERCIAL')),
    empresa_id UUID REFERENCES public.empresas(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    filial_id UUID,
    antes JSONB,
    depois JSONB,
    CONSTRAINT eventos_auditoria_filial_empresa_check CHECK (filial_id IS NULL OR empresa_id IS NOT NULL),
    CONSTRAINT eventos_auditoria_filial_id_empresa_id_fkey
        FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- Stable chronological ordering within a tenant (RF-167/RNF-122).
CREATE INDEX eventos_auditoria_empresa_id_ocorrido_em_id_idx
    ON public.eventos_auditoria(empresa_id, ocorrido_em, id);

ALTER TABLE public.eventos_auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eventos_auditoria FORCE ROW LEVEL SECURITY;
CREATE POLICY eventos_auditoria_migrator ON public.eventos_auditoria
    TO korus_migrator USING (true) WITH CHECK (true);

-- Reuse the existing transaction-local tenant/authorization context.
-- No read policy or query API is introduced. Global writes remain denied until
-- a specifically authorized global use case exists.
CREATE POLICY eventos_auditoria_insert ON public.eventos_auditoria
    FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT current_setting('app.current_empresa_id')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (
                (SELECT NULLIF(current_setting('app.current_access', true), '')) IS NULL
                AND escopo = 'ADMINISTRATIVO'
                AND filial_id IS NULL
            )
            OR (
                (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
                AND escopo = 'OPERACIONAL'
                AND ator_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
                AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
            )
        )
    );

-- Append only for the application. No retention/deletion policy is defined.
REVOKE ALL ON public.eventos_auditoria FROM PUBLIC, korus_runtime;
GRANT INSERT ON public.eventos_auditoria TO korus_runtime;

COMMIT;
