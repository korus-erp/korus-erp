BEGIN;

ALTER TABLE public.sessoes
    ADD COLUMN id UUID NOT NULL DEFAULT gen_random_uuid(),
    ADD COLUMN empresa_snapshot_id UUID REFERENCES public.empresas(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    ADD COLUMN versao_modular BIGINT,
    ADD CONSTRAINT sessoes_fotografia_completa_check CHECK (
      (empresa_snapshot_id IS NULL AND versao_modular IS NULL)
      OR (empresa_snapshot_id IS NOT NULL AND versao_modular IS NOT NULL AND versao_modular > 0)
    );

CREATE UNIQUE INDEX sessoes_id_key ON public.sessoes(id);
CREATE UNIQUE INDEX sessoes_id_empresa_snapshot_id_key ON public.sessoes(id, empresa_snapshot_id);
CREATE INDEX sessoes_empresa_snapshot_id_idx ON public.sessoes(empresa_snapshot_id);

CREATE TABLE public.sessoes_modulos (
    sessao_id UUID NOT NULL,
    empresa_id UUID NOT NULL,
    codigo VARCHAR(32) NOT NULL REFERENCES public.modulos_catalogo(codigo) ON DELETE RESTRICT ON UPDATE RESTRICT,
    PRIMARY KEY (sessao_id, codigo),
    FOREIGN KEY (sessao_id, empresa_id) REFERENCES public.sessoes(id, empresa_snapshot_id)
      ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX sessoes_modulos_codigo_idx ON public.sessoes_modulos(codigo);

ALTER TABLE public.sessoes_modulos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessoes_modulos FORCE ROW LEVEL SECURITY;
CREATE POLICY sessoes_modulos_migrator ON public.sessoes_modulos
    TO korus_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON public.sessoes_modulos FROM PUBLIC, korus_runtime;

CREATE FUNCTION public.korus_proteger_fotografia_sessao() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF ROW(NEW.id, NEW.empresa_snapshot_id, NEW.versao_modular)
       IS DISTINCT FROM ROW(OLD.id, OLD.empresa_snapshot_id, OLD.versao_modular) THEN
        RAISE EXCEPTION 'Identidade da fotografia imutável' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.korus_proteger_fotografia_sessao() FROM PUBLIC, korus_runtime;
CREATE TRIGGER sessoes_fotografia_imutavel
    BEFORE UPDATE OF id, empresa_snapshot_id, versao_modular ON public.sessoes
    FOR EACH ROW EXECUTE FUNCTION public.korus_proteger_fotografia_sessao();

-- One-time cutover. Preserve history and existing global sessions.
UPDATE public.sessoes s
    SET revoked_at = clock_timestamp()
    FROM public.usuarios u
    WHERE u.id = s.usuario_id AND u.perfil <> 'SUPER_ADMIN'
      AND s.revoked_at IS NULL AND s.empresa_snapshot_id IS NULL;

-- The limited path still delegates to this function. Keep its signature and
-- credential revision check. Lock order: user, credential, company, branch,
-- modular configuration, then sessions and authentication event.
CREATE OR REPLACE FUNCTION public.korus_auth_login(p_usuario UUID, p_versao_verificada UUID, p_token_hash TEXT)
RETURNS TABLE(usuario_id UUID, perfil TEXT, empresa_id UUID, filial_id UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_agora TIMESTAMPTZ(3); v_identidade RECORD; v_versao BIGINT; v_estado JSONB; v_sessao UUID;
BEGIN
    PERFORM 1 FROM public.usuarios WHERE id = p_usuario FOR UPDATE;
    PERFORM 1 FROM public.usuario_credenciais c
      WHERE c.usuario_id = p_usuario AND c.algoritmo = 'scrypt'
        AND c.versao = p_versao_verificada
      FOR SHARE;
    IF NOT FOUND THEN RETURN; END IF;

    SELECT * INTO v_identidade FROM public.korus_auth_identidade(p_usuario);
    IF NOT FOUND THEN RETURN; END IF;
    IF v_identidade.empresa_id IS NOT NULL THEN
        PERFORM 1 FROM public.empresas e WHERE e.id = v_identidade.empresa_id
          AND e.status = 'ATIVA' FOR SHARE;
        IF NOT FOUND THEN RETURN; END IF;
        IF v_identidade.filial_id IS NOT NULL THEN
            PERFORM 1 FROM public.filiais f WHERE f.id = v_identidade.filial_id
              AND f.empresa_id = v_identidade.empresa_id AND f.ativa FOR SHARE;
            IF NOT FOUND THEN RETURN; END IF;
        END IF;

        SELECT c.versao INTO v_versao FROM public.empresas_configuracoes_modulares c
          WHERE c.empresa_id = v_identidade.empresa_id FOR SHARE;
        SELECT jsonb_object_agg(m.codigo, m.habilitado) INTO v_estado
          FROM public.empresas_modulos m WHERE m.empresa_id = v_identidade.empresa_id;
        IF v_versao IS NULL OR public.korus_modulos_grafo_valido() IS NOT TRUE
          OR public.korus_estado_modular_valido(v_estado) IS NOT TRUE THEN
            RAISE EXCEPTION 'Configuração modular indisponível' USING ERRCODE = 'K0503';
        END IF;
    END IF;

    v_agora := clock_timestamp();
    UPDATE public.sessoes SET revoked_at = v_agora
      WHERE sessoes.usuario_id = p_usuario AND revoked_at IS NULL;
    INSERT INTO public.sessoes(token_hash, usuario_id, created_at, last_activity_at, empresa_snapshot_id, versao_modular)
      VALUES (p_token_hash, p_usuario, v_agora, v_agora, v_identidade.empresa_id, v_versao)
      RETURNING id INTO v_sessao;
    IF v_versao IS NOT NULL THEN
        INSERT INTO public.sessoes_modulos(sessao_id, empresa_id, codigo)
          SELECT v_sessao, v_identidade.empresa_id, m.key
          FROM jsonb_each(v_estado) m WHERE m.value = 'true'::JSONB;
    END IF;
    INSERT INTO public.eventos_autenticacao(id, usuario_id, acao, created_at)
      VALUES (gen_random_uuid(), p_usuario, 'LOGIN', v_agora);
    RETURN QUERY SELECT v_identidade.usuario_id, v_identidade.perfil, v_identidade.empresa_id, v_identidade.filial_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.korus_auth_validar(p_token_hash TEXT, p_logout BOOLEAN)
RETURNS TABLE(usuario_id UUID, perfil TEXT, empresa_id UUID, filial_id UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE v_usuario UUID; v_sessao public.sessoes%ROWTYPE; v_agora TIMESTAMPTZ(3); v_identidade RECORD;
BEGIN
    SELECT s.usuario_id INTO v_usuario FROM public.sessoes s WHERE s.token_hash = p_token_hash;
    IF v_usuario IS NULL THEN RETURN; END IF;
    PERFORM 1 FROM public.usuarios WHERE id = v_usuario FOR UPDATE;
    SELECT * INTO v_sessao FROM public.sessoes s WHERE s.token_hash = p_token_hash FOR UPDATE;
    IF NOT FOUND OR v_sessao.revoked_at IS NOT NULL THEN RETURN; END IF;
    v_agora := clock_timestamp();
    SELECT * INTO v_identidade FROM public.korus_auth_identidade(v_usuario);
    IF NOT FOUND OR v_sessao.last_activity_at <= v_agora - INTERVAL '15 minutes'
       OR v_identidade.empresa_id IS DISTINCT FROM v_sessao.empresa_snapshot_id THEN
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
    RETURN QUERY SELECT v_identidade.usuario_id, v_identidade.perfil, v_identidade.empresa_id, v_identidade.filial_id;
END;
$$;

-- Called only by the server using the existing token-derived digest. Validate
-- and renew once, then project the immutable capabilities. The internal UUID is
-- returned to the server only, never by the HTTP contract.
CREATE FUNCTION public.korus_auth_validar_com_fotografia(p_token_hash TEXT, p_logout BOOLEAN)
RETURNS TABLE(usuario_id UUID, perfil TEXT, empresa_id UUID, filial_id UUID, usuario_nome TEXT,
  sessao_id UUID, capacidades TEXT[])
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
    WITH identidade AS MATERIALIZED (
      SELECT * FROM public.korus_auth_validar(p_token_hash, p_logout)
    )
    SELECT i.usuario_id, i.perfil, i.empresa_id, i.filial_id, u.nome, s.id,
      ARRAY(SELECT m.codigo::TEXT FROM public.sessoes_modulos m WHERE m.sessao_id = s.id ORDER BY m.codigo)
    FROM identidade i
    JOIN public.usuarios u ON u.id = i.usuario_id
    JOIN public.sessoes s ON s.token_hash = p_token_hash AND s.usuario_id = i.usuario_id
$$;

-- On-demand gate for the existing tenant executor. Return NULL for an invalid
-- context/session and an empty array for a valid session without capabilities.
-- READ ONLY transactions use the same checks with no row locks or renewal.
CREATE FUNCTION public.korus_capacidades_da_sessao(p_sessao UUID, p_escrita BOOLEAN)
RETURNS TEXT[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_usuario UUID := NULLIF(current_setting('app.current_usuario_id', true), '')::UUID;
    v_empresa UUID := NULLIF(current_setting('app.current_empresa_id', true), '')::UUID;
    v_filial UUID := NULLIF(current_setting('app.current_filial_id', true), '')::UUID;
    v_acesso TEXT := NULLIF(current_setting('app.current_access', true), '');
BEGIN
    IF (v_acesso IN ('READ_ONLY','READ_WRITE')) IS NOT TRUE
      OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN RETURN NULL; END IF;
    IF p_escrita IS TRUE THEN
        IF v_acesso <> 'READ_WRITE' OR current_setting('transaction_read_only') = 'on' THEN RETURN NULL; END IF;
        PERFORM 1 FROM public.usuarios u WHERE u.id = v_usuario FOR SHARE;
        PERFORM 1 FROM public.empresas e WHERE e.id = v_empresa FOR SHARE;
        PERFORM 1 FROM public.filiais f WHERE f.id = v_filial AND f.empresa_id = v_empresa FOR SHARE;
        PERFORM 1 FROM public.sessoes s WHERE s.id = p_sessao AND s.usuario_id = v_usuario
          AND s.empresa_snapshot_id = v_empresa AND s.revoked_at IS NULL FOR SHARE;
        IF NOT FOUND OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN RETURN NULL; END IF;
    END IF;
    RETURN (
      SELECT ARRAY(SELECT m.codigo::TEXT FROM public.sessoes_modulos m WHERE m.sessao_id = s.id ORDER BY m.codigo)
      FROM public.sessoes s WHERE s.id = p_sessao AND s.usuario_id = v_usuario
        AND s.empresa_snapshot_id = v_empresa AND s.versao_modular IS NOT NULL
        AND s.revoked_at IS NULL AND s.last_activity_at > clock_timestamp() - INTERVAL '15 minutes'
    );
END;
$$;

-- Administrative White-label uses the current configuration of the company
-- already scoped by its repository. This function cannot select other codes
-- or receive arbitrary tenant identifiers. Serialize with a concurrent toggle.
CREATE FUNCTION public.korus_white_label_capacidade_atual() RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_empresa UUID := NULLIF(current_setting('app.white_label_empresa_id', true), '')::UUID;
  v_estado JSONB;
BEGIN
    IF v_empresa IS NULL OR public.korus_admin_autorizado() IS NOT TRUE THEN RETURN false; END IF;
    PERFORM 1 FROM public.empresas_configuracoes_modulares c
      WHERE c.empresa_id = v_empresa FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
    SELECT jsonb_object_agg(m.codigo, m.habilitado) INTO v_estado
      FROM public.empresas_modulos m WHERE m.empresa_id = v_empresa;
    RETURN public.korus_modulos_grafo_valido() IS TRUE
      AND public.korus_estado_modular_valido(v_estado) IS TRUE
      AND (v_estado->'WHITE_LABEL' = 'true'::JSONB) IS TRUE;
END;
$$;

-- White-label locks its target company before checking capability. Take a
-- compatible company lock before PATCH waits on the configuration, so its
-- audit's FK check cannot meet the inverse order (configuration, company).
ALTER FUNCTION public.korus_admin_alterar_modulos(UUID, BIGINT, JSONB, TEXT)
    RENAME TO korus_admin_alterar_modulos_empresa_travada;
REVOKE ALL ON FUNCTION public.korus_admin_alterar_modulos_empresa_travada(UUID, BIGINT, JSONB, TEXT)
    FROM PUBLIC, korus_runtime;

CREATE FUNCTION public.korus_admin_alterar_modulos(p_empresa UUID, p_versao BIGINT,
    p_alteracoes JSONB, p_justificativa TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF public.korus_admin_autorizado() IS NOT TRUE THEN
      RAISE EXCEPTION 'Acesso administrativo necessário' USING ERRCODE = 'K0403';
    END IF;
    PERFORM 1 FROM public.empresas e WHERE e.id = p_empresa FOR KEY SHARE;
    RETURN public.korus_admin_alterar_modulos_empresa_travada(p_empresa, p_versao, p_alteracoes, p_justificativa);
END;
$$;
REVOKE ALL ON FUNCTION public.korus_admin_alterar_modulos(UUID, BIGINT, JSONB, TEXT)
    FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_admin_alterar_modulos(UUID, BIGINT, JSONB, TEXT)
    TO korus_runtime;

REVOKE ALL ON FUNCTION public.korus_auth_validar_com_fotografia(TEXT, BOOLEAN),
    public.korus_capacidades_da_sessao(UUID, BOOLEAN), public.korus_white_label_capacidade_atual()
    FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_auth_validar_com_fotografia(TEXT, BOOLEAN),
    public.korus_capacidades_da_sessao(UUID, BOOLEAN), public.korus_white_label_capacidade_atual()
    TO korus_runtime;

COMMIT;
