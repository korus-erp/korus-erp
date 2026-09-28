BEGIN;

-- Non-secret revision, independent of password material. Existing scrypt hashes
-- are preserved. A database trigger covers all writers, not just Prisma.
ALTER TABLE public.usuario_credenciais
    ADD COLUMN versao UUID NOT NULL DEFAULT gen_random_uuid();

CREATE FUNCTION public.korus_auth_versionar_credencial()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    -- Always replace caller-supplied versions, including on reinsertion or when
    -- a previous password is restored (ABA). Timestamps are not revision IDs.
    NEW.versao := gen_random_uuid();
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.korus_auth_versionar_credencial() FROM PUBLIC, korus_runtime;
CREATE TRIGGER credenciais_renovam_versao BEFORE INSERT OR UPDATE ON public.usuario_credenciais
FOR EACH ROW EXECUTE FUNCTION public.korus_auth_versionar_credencial();

-- Replace return type/signature atomically; do not leave the old hash-taking
-- overload callable. There is no credential-data deletion in this migration.
DROP FUNCTION public.korus_auth_credencial(TEXT);
DROP FUNCTION public.korus_auth_login(UUID, TEXT, TEXT);

CREATE FUNCTION public.korus_auth_credencial(p_email TEXT)
RETURNS TABLE(usuario_id UUID, senha_hash TEXT, algoritmo TEXT, versao UUID)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
    SELECT u.id, c.senha_hash, c.algoritmo, c.versao
    FROM public.usuarios u JOIN public.usuario_credenciais c ON c.usuario_id = u.id
    WHERE u.email = p_email
$$;

CREATE FUNCTION public.korus_auth_login(p_usuario UUID, p_versao_verificada UUID, p_token_hash TEXT)
RETURNS TABLE(usuario_id UUID, perfil TEXT, empresa_id UUID, filial_id UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_agora TIMESTAMPTZ(3);
BEGIN
    PERFORM 1 FROM public.usuarios WHERE id = p_usuario FOR UPDATE;
    -- Compare the observed revision AND hold the credential row through commit.
    -- A concurrent writer that won the lock is rechecked after waiting; a writer
    -- arriving later cannot change the credential between this check and commit.
    PERFORM 1 FROM public.usuario_credenciais c
      WHERE c.usuario_id = p_usuario AND c.algoritmo = 'scrypt'
        AND c.versao = p_versao_verificada
      FOR SHARE;
    IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.korus_auth_identidade(p_usuario)) THEN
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

CREATE OR REPLACE FUNCTION public.korus_auth_validar(p_token_hash TEXT, p_logout BOOLEAN)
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
    IF v_sessao.last_activity_at <= v_agora - INTERVAL '15 minutes'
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

REVOKE ALL ON FUNCTION public.korus_auth_credencial(TEXT),
    public.korus_auth_login(UUID, UUID, TEXT), public.korus_auth_validar(TEXT, BOOLEAN)
    FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_auth_credencial(TEXT),
    public.korus_auth_login(UUID, UUID, TEXT), public.korus_auth_validar(TEXT, BOOLEAN)
    TO korus_runtime;
COMMIT;
