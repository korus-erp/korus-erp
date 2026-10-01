BEGIN;

CREATE TABLE public.sessoes (
    token_hash CHAR(64) PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    usuario_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_activity_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at TIMESTAMPTZ(3)
);
CREATE INDEX sessoes_usuario_id_idx ON public.sessoes(usuario_id);
-- Expired rows still occupy the slot until revoked; every new login revokes it.
-- Historical revoked sessions are deliberately excluded from this constraint.
CREATE UNIQUE INDEX sessoes_uma_nao_revogada_por_usuario
    ON public.sessoes(usuario_id) WHERE revoked_at IS NULL;

CREATE TABLE public.eventos_autenticacao (
    id UUID PRIMARY KEY,
    usuario_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    acao TEXT NOT NULL CHECK (acao IN ('LOGIN', 'LOGOUT')),
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE public.sessoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessoes FORCE ROW LEVEL SECURITY;
CREATE POLICY sessoes_migrator ON public.sessoes TO korus_migrator USING (true) WITH CHECK (true);
ALTER TABLE public.eventos_autenticacao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eventos_autenticacao FORCE ROW LEVEL SECURITY;
CREATE POLICY eventos_autenticacao_migrator ON public.eventos_autenticacao TO korus_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON public.sessoes, public.eventos_autenticacao FROM PUBLIC, korus_runtime;

-- These fixed entry points execute as their migration owner, using its existing
-- explicit RLS policies. No BYPASSRLS, tenant supplied by client, dynamic SQL,
-- generic data access, or runtime DML privileges are introduced.
-- Fully qualified objects and a trusted search_path prevent object shadowing.
CREATE FUNCTION public.korus_auth_credencial(p_email TEXT)
RETURNS TABLE(usuario_id UUID, senha_hash TEXT, algoritmo TEXT)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
    SELECT u.id, c.senha_hash, c.algoritmo
    FROM public.usuarios u JOIN public.usuario_credenciais c ON c.usuario_id = u.id
    WHERE u.email = p_email
$$;

-- Internal helper: no runtime EXECUTE grant. Only returns access claims.
CREATE FUNCTION public.korus_auth_identidade(p_usuario UUID)
RETURNS TABLE(usuario_id UUID, perfil TEXT, empresa_id UUID, filial_id UUID)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
    SELECT u.id, u.perfil::TEXT, u.empresa_id, u.filial_id
    FROM public.usuarios u
    WHERE u.id = p_usuario AND u.estado = 'ATIVA' AND u.habilitada
      AND (
        (u.perfil = 'SUPER_ADMIN' AND u.empresa_id IS NULL AND u.filial_id IS NULL)
        OR (
          EXISTS (SELECT 1 FROM public.empresas e WHERE e.id = u.empresa_id AND e.status = 'ATIVA')
          AND (
            (u.perfil = 'ADMINISTRADOR' AND u.filial_id IS NULL)
            OR (u.perfil = 'OPERACIONAL' AND EXISTS (
              SELECT 1 FROM public.filiais f
              WHERE f.id = u.filial_id AND f.empresa_id = u.empresa_id AND f.ativa
            ))
          )
        )
      )
$$;

CREATE FUNCTION public.korus_auth_login(p_usuario UUID, p_hash_verificado TEXT, p_token_hash TEXT)
RETURNS TABLE(usuario_id UUID, perfil TEXT, empresa_id UUID, filial_id UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_agora TIMESTAMPTZ(3);
BEGIN
    -- Same row lock for login, validation and revocation. Different users do
    -- not contend. Read current states AFTER obtaining the lock (READ COMMITTED).
    PERFORM 1 FROM public.usuarios WHERE id = p_usuario FOR UPDATE;
    IF NOT EXISTS (SELECT 1 FROM public.korus_auth_identidade(p_usuario))
       OR NOT EXISTS (SELECT 1 FROM public.usuario_credenciais c
                      WHERE c.usuario_id = p_usuario AND c.algoritmo = 'scrypt'
                        AND c.senha_hash = p_hash_verificado) THEN
        RETURN;
    END IF;
    v_agora := clock_timestamp();
    UPDATE public.sessoes SET revoked_at = v_agora
      WHERE sessoes.usuario_id = p_usuario AND revoked_at IS NULL;
    INSERT INTO public.sessoes(token_hash, usuario_id, created_at, last_activity_at)
      VALUES (p_token_hash, p_usuario, v_agora, v_agora);
    INSERT INTO public.eventos_autenticacao(id, usuario_id, acao, created_at)
      VALUES (gen_random_uuid(), p_usuario, 'LOGIN', v_agora);
    RETURN QUERY SELECT * FROM public.korus_auth_identidade(p_usuario);
END;
$$;

CREATE FUNCTION public.korus_auth_validar(p_token_hash TEXT, p_logout BOOLEAN)
RETURNS TABLE(usuario_id UUID, perfil TEXT, empresa_id UUID, filial_id UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_usuario UUID; v_sessao public.sessoes%ROWTYPE; v_agora TIMESTAMPTZ(3);
BEGIN
    SELECT s.usuario_id INTO v_usuario FROM public.sessoes s WHERE s.token_hash = p_token_hash;
    IF v_usuario IS NULL THEN RETURN; END IF;
    PERFORM 1 FROM public.usuarios WHERE id = v_usuario FOR UPDATE;
    SELECT * INTO v_sessao FROM public.sessoes s WHERE s.token_hash = p_token_hash FOR UPDATE;
    v_agora := clock_timestamp();
    IF v_sessao.revoked_at IS NOT NULL THEN RETURN; END IF;
    IF v_sessao.last_activity_at < v_agora - INTERVAL '15 minutes'
       OR NOT EXISTS (SELECT 1 FROM public.korus_auth_identidade(v_usuario)) THEN
        UPDATE public.sessoes SET revoked_at = v_agora WHERE token_hash = p_token_hash;
        RETURN;
    END IF;
    UPDATE public.sessoes
       SET last_activity_at = greatest(last_activity_at, v_agora),
           revoked_at = CASE WHEN p_logout THEN v_agora ELSE NULL END
       WHERE token_hash = p_token_hash AND revoked_at IS NULL;
    IF p_logout THEN
        INSERT INTO public.eventos_autenticacao(id, usuario_id, acao, created_at)
          VALUES (gen_random_uuid(), v_usuario, 'LOGOUT', v_agora);
    END IF;
    RETURN QUERY SELECT * FROM public.korus_auth_identidade(v_usuario);
END;
$$;

-- State transitions invalidate sessions even when block/unblock both occur
-- between HTTP requests. Existing administrative DML permissions stay unchanged.
CREATE FUNCTION public.korus_auth_revogar_por_estado()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_usuario UUID;
BEGIN
    IF TG_TABLE_NAME = 'usuarios' THEN
        UPDATE public.sessoes SET revoked_at = clock_timestamp()
          WHERE usuario_id = NEW.id AND revoked_at IS NULL;
    ELSE
        FOR v_usuario IN
          SELECT u.id FROM public.usuarios u
          WHERE (TG_TABLE_NAME = 'empresas' AND u.empresa_id = NEW.id)
             OR (TG_TABLE_NAME = 'filiais' AND u.filial_id = NEW.id AND u.perfil = 'OPERACIONAL')
          ORDER BY u.id FOR UPDATE
        LOOP
          UPDATE public.sessoes SET revoked_at = clock_timestamp()
            WHERE usuario_id = v_usuario AND revoked_at IS NULL;
        END LOOP;
    END IF;
    RETURN NULL;
END;
$$;
CREATE TRIGGER usuarios_revogam_sessoes AFTER UPDATE ON public.usuarios
FOR EACH ROW WHEN (
    OLD.estado IS DISTINCT FROM NEW.estado OR OLD.habilitada IS DISTINCT FROM NEW.habilitada
    OR OLD.empresa_id IS DISTINCT FROM NEW.empresa_id OR OLD.filial_id IS DISTINCT FROM NEW.filial_id
    OR OLD.perfil IS DISTINCT FROM NEW.perfil
) EXECUTE FUNCTION public.korus_auth_revogar_por_estado();
CREATE TRIGGER empresas_revogam_sessoes AFTER UPDATE ON public.empresas
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'BLOQUEADA')
EXECUTE FUNCTION public.korus_auth_revogar_por_estado();
CREATE TRIGGER filiais_revogam_sessoes AFTER UPDATE ON public.filiais
FOR EACH ROW WHEN (OLD.ativa AND NOT NEW.ativa)
EXECUTE FUNCTION public.korus_auth_revogar_por_estado();

REVOKE ALL ON FUNCTION public.korus_auth_credencial(TEXT),
    public.korus_auth_identidade(UUID), public.korus_auth_login(UUID, TEXT, TEXT),
    public.korus_auth_validar(TEXT, BOOLEAN), public.korus_auth_revogar_por_estado()
    FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_auth_credencial(TEXT),
    public.korus_auth_login(UUID, TEXT, TEXT), public.korus_auth_validar(TEXT, BOOLEAN)
    TO korus_runtime;
COMMIT;
