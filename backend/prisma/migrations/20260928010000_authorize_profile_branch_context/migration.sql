BEGIN;

-- Revalidate mutable identity and access state for both the executor's early
-- rejection and every RLS-protected statement. The per-statement policy check
-- closes the window between the initial validation and the protected query.
CREATE FUNCTION public.korus_authorization_contexto_valido(
    p_usuario_id UUID,
    p_perfil public.usuario_perfil,
    p_empresa_id UUID,
    p_filial_id UUID,
    p_access TEXT
)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.usuarios AS u
        JOIN public.empresas AS e ON e.id = u.empresa_id
        WHERE u.id = p_usuario_id
          AND u.perfil = p_perfil
          AND u.empresa_id = p_empresa_id
          AND u.estado = 'ATIVA'
          AND u.habilitada
          AND e.status = 'ATIVA'
          AND (
              (
                  p_perfil = 'ADMINISTRADOR'
                  AND p_access = 'READ_ONLY'
                  AND p_filial_id IS NULL
              )
              OR (
                  p_perfil = 'ADMINISTRADOR'
                  AND p_access = 'READ_WRITE'
                  AND EXISTS (
                      SELECT 1
                      FROM public.filiais AS f
                      WHERE f.id = p_filial_id
                        AND f.empresa_id = p_empresa_id
                        AND f.ativa
                  )
              )
              OR (
                  p_perfil = 'OPERACIONAL'
                  AND p_access = 'READ_WRITE'
                  AND u.filial_id = p_filial_id
                  AND EXISTS (
                      SELECT 1
                      FROM public.filiais AS f
                      WHERE f.id = p_filial_id
                        AND f.empresa_id = p_empresa_id
                        AND f.ativa
                  )
              )
          )
    )
$$;

CREATE FUNCTION public.korus_authorization_contexto_atual_valido()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT
        NULLIF(current_setting('app.current_access', true), '') IS NULL
        OR public.korus_authorization_contexto_valido(
            NULLIF(current_setting('app.current_usuario_id', true), '')::UUID,
            NULLIF(current_setting('app.current_perfil', true), '')::public.usuario_perfil,
            NULLIF(current_setting('app.current_empresa_id', true), '')::UUID,
            NULLIF(current_setting('app.current_filial_id', true), '')::UUID,
            NULLIF(current_setting('app.current_access', true), '')
        )
$$;

REVOKE ALL ON FUNCTION public.korus_authorization_contexto_valido(
    UUID, public.usuario_perfil, UUID, UUID, TEXT
) FROM PUBLIC, korus_runtime;
REVOKE ALL ON FUNCTION public.korus_authorization_contexto_atual_valido()
    FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_authorization_contexto_valido(
    UUID, public.usuario_perfil, UUID, UUID, TEXT
) TO korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_authorization_contexto_atual_valido()
    TO korus_runtime;

-- The legacy tenant-only context remains available to internal foundation
-- operations. Authenticated operations additionally set current_access and
-- current_filial_id, which narrow RLS to one active branch or to an active-only
-- consolidated read. Unknown access values fail closed.
DROP POLICY "empresas_tenant_isolation" ON public.empresas;
CREATE POLICY "empresas_tenant_isolation" ON public.empresas
    FOR ALL TO korus_runtime
    USING (
        id = (SELECT current_setting('app.current_empresa_id')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    )
    WITH CHECK (
        id = (SELECT current_setting('app.current_empresa_id')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

DROP POLICY "filiais_tenant_isolation" ON public.filiais;
CREATE POLICY "filiais_tenant_isolation" ON public.filiais
    FOR ALL TO korus_runtime
    USING (
        empresa_id = (SELECT current_setting('app.current_empresa_id')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (SELECT NULLIF(current_setting('app.current_access', true), '')) IS NULL
            OR (
                (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
                AND id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
                AND ativa
            )
            OR (
                (SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
                AND ativa
            )
        )
    )
    WITH CHECK (
        empresa_id = (SELECT current_setting('app.current_empresa_id')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (SELECT NULLIF(current_setting('app.current_access', true), '')) IS NULL
            OR (
                (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
                AND id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
                AND ativa
            )
        )
    );

DROP POLICY "usuarios_tenant_isolation" ON public.usuarios;
CREATE POLICY "usuarios_tenant_isolation" ON public.usuarios
    FOR ALL TO korus_runtime
    USING (
        empresa_id = (SELECT current_setting('app.current_empresa_id')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (SELECT NULLIF(current_setting('app.current_access', true), '')) IS NULL
            OR (
                (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
                AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
            )
            OR (
                (SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
                AND (
                    filial_id IS NULL
                    OR EXISTS (
                        SELECT 1
                        FROM public.filiais
                        WHERE filiais.id = usuarios.filial_id
                          AND filiais.empresa_id = usuarios.empresa_id
                          AND filiais.ativa
                    )
                )
            )
        )
    )
    WITH CHECK (
        empresa_id = (SELECT current_setting('app.current_empresa_id')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (SELECT NULLIF(current_setting('app.current_access', true), '')) IS NULL
            OR (
                (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
                AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
            )
        )
    );

DROP POLICY "usuario_credenciais_tenant_isolation"
    ON public.usuario_credenciais;
CREATE POLICY "usuario_credenciais_tenant_isolation"
    ON public.usuario_credenciais
    FOR ALL TO korus_runtime
    USING (
        (SELECT public.korus_authorization_contexto_atual_valido())
        AND EXISTS (
            SELECT 1
            FROM public.usuarios
            WHERE usuarios.id = usuario_credenciais.usuario_id
              AND usuarios.empresa_id = (
                  SELECT current_setting('app.current_empresa_id')::UUID
              )
        )
    )
    WITH CHECK (
        (SELECT public.korus_authorization_contexto_atual_valido())
        AND EXISTS (
            SELECT 1
            FROM public.usuarios
            WHERE usuarios.id = usuario_credenciais.usuario_id
              AND usuarios.empresa_id = (
                  SELECT current_setting('app.current_empresa_id')::UUID
              )
        )
    );

DROP POLICY "usuario_filial_historico_tenant_isolation"
    ON public.usuario_filial_historico;
CREATE POLICY "usuario_filial_historico_tenant_isolation"
    ON public.usuario_filial_historico
    FOR ALL TO korus_runtime
    USING (
        empresa_id = (SELECT current_setting('app.current_empresa_id')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (SELECT NULLIF(current_setting('app.current_access', true), '')) IS NULL
            OR (
                (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
                AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
            )
            OR (
                (SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
                AND EXISTS (
                    SELECT 1
                    FROM public.filiais
                    WHERE filiais.id = usuario_filial_historico.filial_id
                      AND filiais.empresa_id = usuario_filial_historico.empresa_id
                      AND filiais.ativa
                )
            )
        )
        AND EXISTS (
            SELECT 1
            FROM public.usuarios
            WHERE usuarios.id = usuario_filial_historico.usuario_id
              AND usuarios.empresa_id = usuario_filial_historico.empresa_id
        )
    )
    WITH CHECK (
        empresa_id = (SELECT current_setting('app.current_empresa_id')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (SELECT NULLIF(current_setting('app.current_access', true), '')) IS NULL
            OR (
                (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
                AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
            )
        )
        AND EXISTS (
            SELECT 1
            FROM public.usuarios
            WHERE usuarios.id = usuario_filial_historico.usuario_id
              AND usuarios.empresa_id = usuario_filial_historico.empresa_id
        )
    );

COMMIT;
