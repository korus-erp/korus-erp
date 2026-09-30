BEGIN;

CREATE TYPE public.ator_auditoria_tipo AS ENUM ('USUARIO', 'SISTEMA');

ALTER TABLE public.eventos_auditoria
    RENAME COLUMN ator_id TO ator_usuario_id;
ALTER TABLE public.eventos_auditoria
    RENAME CONSTRAINT eventos_auditoria_ator_id_fkey
    TO eventos_auditoria_ator_usuario_id_fkey;
ALTER TABLE public.eventos_auditoria
    ALTER COLUMN ator_usuario_id DROP NOT NULL,
    ADD COLUMN ator_tipo public.ator_auditoria_tipo,
    ADD COLUMN ator_identificador_tecnico TEXT;

UPDATE public.eventos_auditoria
SET ator_tipo = 'USUARIO';

ALTER TABLE public.eventos_auditoria
    ALTER COLUMN ator_tipo SET NOT NULL,
    ADD CONSTRAINT eventos_auditoria_ator_identificacao_check CHECK (
        (
            ator_tipo = 'USUARIO'
            AND ator_usuario_id IS NOT NULL
            AND ator_identificador_tecnico IS NULL
        )
        OR
        (
            ator_tipo = 'SISTEMA'
            AND ator_usuario_id IS NULL
            AND ator_identificador_tecnico IS NOT NULL
            AND btrim(ator_identificador_tecnico) <> ''
        )
    );

-- Preserve the existing transaction-local tenant/authorization boundary while
-- making the authenticated-user check explicit for operational events.
DROP POLICY eventos_auditoria_insert ON public.eventos_auditoria;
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
                AND ator_tipo = 'USUARIO'
                AND ator_usuario_id = (
                    SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
                )
                AND filial_id = (
                    SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID
                )
            )
        )
    );

COMMIT;
