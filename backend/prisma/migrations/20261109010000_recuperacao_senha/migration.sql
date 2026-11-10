BEGIN;

CREATE TABLE public.recuperacoes_senha (
  usuario_id UUID PRIMARY KEY REFERENCES public.usuarios(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  solicitado_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  estado TEXT NOT NULL DEFAULT 'SOLICITADO' CHECK (estado IN ('SOLICITADO', 'PROCESSANDO', 'ENVIADO', 'CONSUMIDO')),
  token_hash CHAR(64) UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expira_em TIMESTAMPTZ(3),
  consumido_em TIMESTAMPTZ(3),
  tentativa_id UUID,
  lease_ate TIMESTAMPTZ(3),
  proxima_tentativa_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  enviado_em TIMESTAMPTZ(3),
  CHECK ((token_hash IS NULL) = (expira_em IS NULL)),
  CHECK ((estado = 'CONSUMIDO') = (consumido_em IS NOT NULL)),
  CHECK (estado <> 'PROCESSANDO' OR (tentativa_id IS NOT NULL AND lease_ate IS NOT NULL)),
  CHECK (estado <> 'ENVIADO' OR enviado_em IS NOT NULL)
);
CREATE INDEX recuperacoes_senha_pendentes_idx ON public.recuperacoes_senha(proxima_tentativa_em, usuario_id)
  WHERE estado IN ('SOLICITADO', 'PROCESSANDO');
ALTER TABLE public.recuperacoes_senha ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recuperacoes_senha FORCE ROW LEVEL SECURITY;
CREATE POLICY recuperacoes_senha_migrator ON public.recuperacoes_senha TO korus_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON public.recuperacoes_senha FROM PUBLIC, korus_runtime;

-- Pre-tenant entry point: fixed lookup by globally unique email, no user/tenant
-- identifiers returned to the HTTP caller. Same receipt for every account state.
CREATE FUNCTION public.korus_recuperacao_elegivel(p_usuario UUID) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE;
BEGIN
  SELECT * INTO u FROM public.usuarios WHERE id = p_usuario FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  -- Never wait for a branch/company while holding the user: their administrative
  -- commands acquire these locks in another order. Contention fails closed.
  IF u.perfil = 'OPERACIONAL' THEN
    PERFORM 1 FROM public.filiais WHERE id = u.filial_id AND empresa_id = u.empresa_id AND ativa FOR SHARE NOWAIT;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  IF u.empresa_id IS NOT NULL THEN
    PERFORM 1 FROM public.empresas WHERE id = u.empresa_id AND status = 'ATIVA' FOR SHARE NOWAIT;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.korus_auth_identidade(u.id))
    AND EXISTS (SELECT 1 FROM public.usuario_credenciais WHERE usuario_id = u.id);
EXCEPTION WHEN lock_not_available THEN RETURN false;
END $$;

CREATE FUNCTION public.korus_recuperacao_solicitar(p_email TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; r public.recuperacoes_senha%ROWTYPE; v_agora TIMESTAMPTZ(3);
BEGIN
  SELECT * INTO u FROM public.usuarios WHERE email = p_email FOR UPDATE;
  IF NOT FOUND OR public.korus_recuperacao_elegivel(u.id) IS NOT TRUE THEN RETURN; END IF;
  SELECT * INTO r FROM public.recuperacoes_senha WHERE usuario_id = u.id FOR UPDATE;
  v_agora := clock_timestamp();
  IF FOUND AND (r.solicitado_em > v_agora - INTERVAL '1 minute' OR r.enviado_em > v_agora - INTERVAL '1 minute'
    OR r.estado IN ('SOLICITADO', 'PROCESSANDO')) THEN RETURN; END IF;
  INSERT INTO public.recuperacoes_senha(usuario_id, solicitado_em, proxima_tentativa_em) VALUES (u.id, v_agora, v_agora)
  ON CONFLICT (usuario_id) DO UPDATE SET solicitado_em = v_agora, estado = 'SOLICITADO', token_hash = NULL,
    expira_em = NULL, consumido_em = NULL, tentativa_id = NULL, lease_ate = NULL, enviado_em = NULL, proxima_tentativa_em = v_agora;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_identificador_tecnico, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id)
    VALUES (gen_random_uuid(), 'SISTEMA', 'korus.recuperacao', 'SOLICITAR_RECUPERACAO', 'USUARIO', u.id, 'SUCESSO',
      CASE WHEN u.perfil = 'OPERACIONAL' THEN 'OPERACIONAL' ELSE 'ADMINISTRATIVO' END, u.empresa_id, u.filial_id);
END $$;
REVOKE ALL ON FUNCTION public.korus_recuperacao_solicitar(TEXT) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_recuperacao_solicitar(TEXT) TO korus_runtime;

CREATE FUNCTION public.korus_recuperacao_reservar(p_token_hash TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; r public.recuperacoes_senha%ROWTYPE; v_agora TIMESTAMPTZ(3);
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
  SELECT usuarios.* INTO u FROM public.usuarios usuarios JOIN public.recuperacoes_senha pedido ON pedido.usuario_id = usuarios.id
    WHERE pedido.proxima_tentativa_em <= clock_timestamp()
      AND (pedido.estado = 'SOLICITADO' OR (pedido.estado = 'PROCESSANDO' AND pedido.lease_ate <= clock_timestamp()))
      AND EXISTS (SELECT 1 FROM public.korus_auth_identidade(usuarios.id))
    ORDER BY pedido.proxima_tentativa_em, usuarios.id LIMIT 1 FOR UPDATE OF usuarios SKIP LOCKED;
  IF NOT FOUND OR public.korus_recuperacao_elegivel(u.id) IS NOT TRUE THEN RETURN NULL; END IF;
  SELECT * INTO r FROM public.recuperacoes_senha WHERE usuario_id = u.id FOR UPDATE;
  v_agora := clock_timestamp();
  IF NOT FOUND OR r.proxima_tentativa_em > v_agora OR NOT (r.estado = 'SOLICITADO' OR (r.estado = 'PROCESSANDO' AND r.lease_ate <= v_agora)) THEN RETURN NULL; END IF;
  UPDATE public.recuperacoes_senha SET estado = 'PROCESSANDO', token_hash = p_token_hash,
    expira_em = v_agora + INTERVAL '30 minutes', tentativa_id = gen_random_uuid(), lease_ate = v_agora + INTERVAL '5 minutes',
    enviado_em = NULL WHERE usuario_id = u.id RETURNING * INTO r;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_identificador_tecnico, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id)
    VALUES (gen_random_uuid(), 'SISTEMA', 'korus.recuperacao.smtp', 'INICIAR_ENVIO_RECUPERACAO', 'USUARIO', u.id, 'SUCESSO',
      CASE WHEN u.perfil = 'OPERACIONAL' THEN 'OPERACIONAL' ELSE 'ADMINISTRATIVO' END, u.empresa_id, u.filial_id);
  RETURN jsonb_build_object('usuarioId', u.id, 'email', u.email, 'tentativaId', r.tentativa_id);
END $$;

CREATE FUNCTION public.korus_recuperacao_concluir(p_usuario UUID, p_tentativa UUID, p_enviado BOOLEAN) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; r public.recuperacoes_senha%ROWTYPE;
BEGIN
  SELECT * INTO u FROM public.usuarios WHERE id = p_usuario FOR UPDATE;
  IF NOT FOUND OR p_enviado IS NULL THEN RETURN false; END IF;
  SELECT * INTO r FROM public.recuperacoes_senha WHERE usuario_id = u.id FOR UPDATE;
  IF NOT FOUND OR r.tentativa_id IS DISTINCT FROM p_tentativa OR r.estado NOT IN ('PROCESSANDO', 'CONSUMIDO') THEN RETURN false; END IF;
  UPDATE public.recuperacoes_senha SET
    estado = CASE WHEN r.estado = 'CONSUMIDO' THEN 'CONSUMIDO' WHEN p_enviado THEN 'ENVIADO' ELSE 'SOLICITADO' END,
    enviado_em = CASE WHEN p_enviado THEN clock_timestamp() ELSE enviado_em END,
    token_hash = CASE WHEN NOT p_enviado AND r.estado <> 'CONSUMIDO' THEN NULL ELSE token_hash END,
    expira_em = CASE WHEN NOT p_enviado AND r.estado <> 'CONSUMIDO' THEN NULL ELSE expira_em END,
    tentativa_id = NULL, lease_ate = NULL, proxima_tentativa_em = clock_timestamp() + INTERVAL '1 minute'
    WHERE usuario_id = u.id;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_identificador_tecnico, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id)
    VALUES (gen_random_uuid(), 'SISTEMA', 'korus.recuperacao.smtp', CASE WHEN p_enviado THEN 'ENVIAR_RECUPERACAO' ELSE 'FALHAR_ENVIO_RECUPERACAO' END,
      'USUARIO', u.id, CASE WHEN p_enviado THEN 'SUCESSO' ELSE 'FALHA' END,
      CASE WHEN u.perfil = 'OPERACIONAL' THEN 'OPERACIONAL' ELSE 'ADMINISTRATIVO' END, u.empresa_id, u.filial_id);
  RETURN true;
END $$;

CREATE FUNCTION public.korus_recuperacao_redefinir(p_token_hash TEXT, p_senha_hash TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_usuario UUID; u public.usuarios%ROWTYPE; r public.recuperacoes_senha%ROWTYPE; v_agora TIMESTAMPTZ(3);
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' OR p_senha_hash IS NULL
    OR p_senha_hash !~ '^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$' THEN RETURN false; END IF;
  SELECT usuario_id INTO v_usuario FROM public.recuperacoes_senha WHERE token_hash = p_token_hash;
  IF NOT FOUND OR public.korus_recuperacao_elegivel(v_usuario) IS NOT TRUE THEN RETURN false; END IF;
  SELECT * INTO u FROM public.usuarios WHERE id = v_usuario;
  SELECT * INTO r FROM public.recuperacoes_senha WHERE usuario_id = v_usuario FOR UPDATE;
  v_agora := clock_timestamp();
  IF NOT FOUND OR r.token_hash IS DISTINCT FROM p_token_hash OR r.consumido_em IS NOT NULL OR r.expira_em <= v_agora
    OR r.estado NOT IN ('PROCESSANDO', 'ENVIADO') THEN RETURN false; END IF;
  UPDATE public.recuperacoes_senha SET estado = 'CONSUMIDO', consumido_em = v_agora WHERE usuario_id = u.id;
  UPDATE public.usuario_credenciais SET senha_hash = p_senha_hash, algoritmo = 'scrypt', atualizada_em = v_agora WHERE usuario_id = u.id;
  UPDATE public.sessoes SET revoked_at = v_agora WHERE usuario_id = u.id AND revoked_at IS NULL;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id)
    VALUES (gen_random_uuid(), 'USUARIO', u.id, 'REDEFINIR_SENHA', 'USUARIO', u.id, 'SUCESSO',
      CASE WHEN u.perfil = 'OPERACIONAL' THEN 'OPERACIONAL' ELSE 'ADMINISTRATIVO' END, u.empresa_id, u.filial_id);
  RETURN true;
END $$;

-- Changing address, access or branch invalidates queued and already-sent links.
-- Consumed receipts survive credential updates so SMTP acknowledgments cannot
-- resurrect a link consumed while DATA was being acknowledged.
CREATE FUNCTION public.korus_recuperacao_invalidar() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'usuarios' THEN
    DELETE FROM public.recuperacoes_senha WHERE usuario_id = NEW.id;
  ELSIF TG_TABLE_NAME = 'usuario_credenciais' THEN
    DELETE FROM public.recuperacoes_senha WHERE usuario_id = CASE WHEN TG_OP = 'DELETE' THEN OLD.usuario_id ELSE NEW.usuario_id END AND estado <> 'CONSUMIDO';
  ELSIF TG_TABLE_NAME = 'empresas' THEN
    DELETE FROM public.recuperacoes_senha r USING public.usuarios u WHERE r.usuario_id = u.id AND u.empresa_id = NEW.id;
  ELSE
    DELETE FROM public.recuperacoes_senha r USING public.usuarios u WHERE r.usuario_id = u.id AND u.filial_id = NEW.id AND u.perfil = 'OPERACIONAL';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER usuarios_invalidam_recuperacao AFTER UPDATE ON public.usuarios FOR EACH ROW WHEN (
  OLD.email IS DISTINCT FROM NEW.email OR OLD.estado IS DISTINCT FROM NEW.estado OR OLD.habilitada IS DISTINCT FROM NEW.habilitada
  OR OLD.perfil IS DISTINCT FROM NEW.perfil OR OLD.empresa_id IS DISTINCT FROM NEW.empresa_id OR OLD.filial_id IS DISTINCT FROM NEW.filial_id
) EXECUTE FUNCTION public.korus_recuperacao_invalidar();
CREATE TRIGGER credenciais_invalidam_recuperacao AFTER INSERT OR UPDATE OR DELETE ON public.usuario_credenciais FOR EACH ROW EXECUTE FUNCTION public.korus_recuperacao_invalidar();
CREATE TRIGGER empresas_invalidam_recuperacao AFTER UPDATE ON public.empresas FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'BLOQUEADA') EXECUTE FUNCTION public.korus_recuperacao_invalidar();
CREATE TRIGGER filiais_invalidam_recuperacao AFTER UPDATE ON public.filiais FOR EACH ROW WHEN (OLD.ativa AND NOT NEW.ativa) EXECUTE FUNCTION public.korus_recuperacao_invalidar();

REVOKE ALL ON FUNCTION public.korus_recuperacao_elegivel(UUID), public.korus_recuperacao_reservar(TEXT),
  public.korus_recuperacao_concluir(UUID, UUID, BOOLEAN), public.korus_recuperacao_redefinir(TEXT, TEXT), public.korus_recuperacao_invalidar() FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_recuperacao_reservar(TEXT), public.korus_recuperacao_concluir(UUID, UUID, BOOLEAN),
  public.korus_recuperacao_redefinir(TEXT, TEXT) TO korus_runtime;

COMMIT;
