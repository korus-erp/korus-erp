BEGIN;

-- A single recoverable delivery intention per pending administrator. Raw tokens
-- exist only in the worker's memory and in the SMTP message, never in the DB.
CREATE TABLE public.convites_administrador (
  usuario_id UUID PRIMARY KEY REFERENCES public.usuarios(id) ON DELETE RESTRICT,
  estado TEXT NOT NULL DEFAULT 'SOLICITADO' CHECK (estado IN ('SOLICITADO', 'PROCESSANDO', 'ENVIADO', 'CONSUMIDO')),
  token_hash CHAR(64) UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expira_em TIMESTAMPTZ(3),
  consumido_em TIMESTAMPTZ(3),
  tentativa_id UUID,
  lease_ate TIMESTAMPTZ(3),
  proxima_tentativa_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  tentativas INTEGER NOT NULL DEFAULT 0 CHECK (tentativas >= 0),
  enviado_em TIMESTAMPTZ(3),
  criado_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((token_hash IS NULL) = (expira_em IS NULL)),
  CHECK ((estado = 'CONSUMIDO') = (consumido_em IS NOT NULL)),
  CHECK (estado <> 'PROCESSANDO' OR (tentativa_id IS NOT NULL AND lease_ate IS NOT NULL)),
  CHECK (estado <> 'ENVIADO' OR enviado_em IS NOT NULL)
);
CREATE INDEX convites_administrador_pendentes_idx ON public.convites_administrador(proxima_tentativa_em, usuario_id)
  WHERE estado IN ('SOLICITADO', 'PROCESSANDO');
CREATE TABLE public.convite_limites (
  ip_hash CHAR(64) PRIMARY KEY CHECK (ip_hash ~ '^[0-9a-f]{64}$'),
  inicio TIMESTAMPTZ(3) NOT NULL,
  tentativas INTEGER NOT NULL CHECK (tentativas BETWEEN 1 AND 5)
);
ALTER TABLE public.convites_administrador ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.convites_administrador FORCE ROW LEVEL SECURITY;
CREATE POLICY convites_administrador_migrator ON public.convites_administrador TO korus_migrator USING (true) WITH CHECK (true);
ALTER TABLE public.convite_limites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.convite_limites FORCE ROW LEVEL SECURITY;
CREATE POLICY convite_limites_migrator ON public.convite_limites TO korus_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON public.convites_administrador, public.convite_limites FROM PUBLIC, korus_runtime;

CREATE FUNCTION public.korus_admin_criar_administrador(p_empresa UUID, p_nome TEXT, p_email TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_usuario UUID; v_constraint TEXT;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403'; END IF;
  IF p_nome IS NULL OR length(btrim(p_nome)) NOT BETWEEN 1 AND 200 OR p_email IS NULL OR length(p_email) > 254
    OR p_email !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$'
  THEN RAISE EXCEPTION 'Cadastro inválido' USING ERRCODE = 'K0400'; END IF;
  PERFORM 1 FROM public.empresas WHERE id = p_empresa FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Empresa não encontrada' USING ERRCODE = 'K0404'; END IF;
  INSERT INTO public.usuarios(id, nome, email, perfil, estado, habilitada, empresa_id, filial_id, updated_at)
    VALUES (gen_random_uuid(), btrim(p_nome), btrim(p_email), 'ADMINISTRADOR', 'PENDENTE_ATIVACAO', false, p_empresa, NULL, clock_timestamp()) RETURNING id INTO v_usuario;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade, entidade_id, resultado, escopo, empresa_id, depois)
    VALUES (gen_random_uuid(), 'USUARIO', NULLIF(current_setting('app.current_usuario_id', true), '')::UUID,
      'CRIAR_ADMINISTRADOR', 'USUARIO', v_usuario, 'SUCESSO', 'ADMINISTRATIVO', p_empresa,
      jsonb_build_object('perfil', 'ADMINISTRADOR', 'estado', 'PENDENTE_ATIVACAO', 'habilitada', false));
  RETURN jsonb_build_object('id', v_usuario, 'empresaId', p_empresa, 'estado', 'PENDENTE_ATIVACAO');
EXCEPTION WHEN unique_violation THEN
  GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
  IF v_constraint = 'usuarios_email_key' THEN RAISE EXCEPTION 'E-mail já cadastrado' USING ERRCODE = 'K0409'; END IF;
  RAISE;
END $$;

CREATE FUNCTION public.korus_admin_solicitar_convite(p_usuario UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; c public.convites_administrador%ROWTYPE;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403'; END IF;
  SELECT * INTO u FROM public.usuarios WHERE id = p_usuario FOR UPDATE;
  IF NOT FOUND OR u.perfil <> 'ADMINISTRADOR' THEN RAISE EXCEPTION 'Administrador não encontrado' USING ERRCODE = 'K0404'; END IF;
  IF u.estado <> 'PENDENTE_ATIVACAO' OR u.habilitada THEN RAISE EXCEPTION 'Conta indisponível' USING ERRCODE = 'K0409'; END IF;
  SELECT * INTO c FROM public.convites_administrador WHERE usuario_id = p_usuario FOR UPDATE;
  -- Repeated requests never rotate a still-live invitation or duplicate work.
  IF FOUND AND (c.estado IN ('SOLICITADO', 'PROCESSANDO') OR (c.estado = 'ENVIADO' AND c.expira_em > clock_timestamp())) THEN RETURN; END IF;
  INSERT INTO public.convites_administrador(usuario_id) VALUES (p_usuario)
    ON CONFLICT (usuario_id) DO UPDATE SET estado = 'SOLICITADO', token_hash = NULL, expira_em = NULL,
      consumido_em = NULL, tentativa_id = NULL, lease_ate = NULL, enviado_em = NULL, proxima_tentativa_em = clock_timestamp();
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade, entidade_id, resultado, escopo, empresa_id, depois)
    VALUES (gen_random_uuid(), 'USUARIO', NULLIF(current_setting('app.current_usuario_id', true), '')::UUID,
      'SOLICITAR_CONVITE', 'USUARIO', p_usuario, 'SUCESSO', 'ADMINISTRATIVO', u.empresa_id, '{"estado":"SOLICITADO"}');
END $$;

-- Distributed fixed window measured from the first request: at most five
-- attempts per minute, including malformed/invalid invitations.
CREATE FUNCTION public.korus_convite_limitar(p_ip_hash TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_count INTEGER; v_agora TIMESTAMPTZ(3) := clock_timestamp();
BEGIN
  IF p_ip_hash IS NULL OR p_ip_hash !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
  DELETE FROM public.convite_limites WHERE inicio < v_agora - INTERVAL '1 minute';
  INSERT INTO public.convite_limites(ip_hash, inicio, tentativas) VALUES (p_ip_hash, v_agora, 1)
    ON CONFLICT (ip_hash) DO UPDATE SET tentativas = public.convite_limites.tentativas + 1
    WHERE public.convite_limites.tentativas < 5 RETURNING tentativas INTO v_count;
  RETURN v_count IS NOT NULL;
END $$;

CREATE FUNCTION public.korus_convite_obter_entrega(p_token_hash TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; c public.convites_administrador%ROWTYPE; v_agora TIMESTAMPTZ(3) := clock_timestamp();
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Hash inválido' USING ERRCODE = 'K0400'; END IF;
  -- Lock order everywhere: user, then invitation. SKIP LOCKED allows workers
  -- to pick different users without holding a DB transaction over SMTP.
  SELECT usuarios.* INTO u FROM public.usuarios usuarios JOIN public.convites_administrador convite ON convite.usuario_id = usuarios.id
    JOIN public.empresas empresa ON empresa.id = usuarios.empresa_id
    WHERE usuarios.estado = 'PENDENTE_ATIVACAO' AND NOT usuarios.habilitada AND usuarios.perfil = 'ADMINISTRADOR' AND empresa.status = 'ATIVA'
      AND convite.proxima_tentativa_em <= v_agora
      AND (convite.estado = 'SOLICITADO' OR (convite.estado = 'PROCESSANDO' AND convite.lease_ate < v_agora))
    ORDER BY convite.proxima_tentativa_em, usuarios.id LIMIT 1 FOR UPDATE OF usuarios SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.convites_administrador WHERE usuario_id = u.id FOR UPDATE;
  IF c.proxima_tentativa_em > clock_timestamp() OR NOT (c.estado = 'SOLICITADO' OR (c.estado = 'PROCESSANDO' AND c.lease_ate < clock_timestamp())) THEN RETURN NULL; END IF;
  UPDATE public.convites_administrador SET estado = 'PROCESSANDO', token_hash = p_token_hash,
    expira_em = v_agora + INTERVAL '24 hours', tentativa_id = gen_random_uuid(), lease_ate = v_agora + INTERVAL '5 minutes',
    tentativas = tentativas + 1, enviado_em = NULL WHERE usuario_id = u.id RETURNING * INTO c;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_identificador_tecnico, acao, entidade, entidade_id, resultado, escopo, empresa_id, depois)
    VALUES (gen_random_uuid(), 'SISTEMA', 'korus.convites.smtp', 'INICIAR_ENVIO_CONVITE', 'USUARIO', u.id, 'SUCESSO', 'ADMINISTRATIVO', u.empresa_id,
      jsonb_build_object('estado', 'PROCESSANDO', 'tentativa', c.tentativas));
  RETURN jsonb_build_object('usuarioId', u.id, 'email', u.email, 'tentativaId', c.tentativa_id);
END $$;

CREATE FUNCTION public.korus_convite_concluir_entrega(p_usuario UUID, p_tentativa UUID, p_enviado BOOLEAN) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; c public.convites_administrador%ROWTYPE;
BEGIN
  IF p_enviado IS NULL THEN RETURN false; END IF;
  SELECT * INTO u FROM public.usuarios WHERE id = p_usuario FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO c FROM public.convites_administrador WHERE usuario_id = p_usuario FOR UPDATE;
  IF NOT FOUND OR c.tentativa_id IS DISTINCT FROM p_tentativa OR c.estado NOT IN ('PROCESSANDO', 'CONSUMIDO') THEN RETURN false; END IF;
  -- A recipient may activate while the SMTP acknowledgment is being committed.
  -- Never overwrite that consumption or enable an already-used invitation.
  UPDATE public.convites_administrador SET
    estado = CASE WHEN c.estado = 'CONSUMIDO' THEN 'CONSUMIDO' WHEN p_enviado THEN 'ENVIADO' ELSE 'SOLICITADO' END,
    enviado_em = CASE WHEN p_enviado THEN clock_timestamp() ELSE enviado_em END,
    tentativa_id = NULL, lease_ate = NULL, proxima_tentativa_em = clock_timestamp() + INTERVAL '1 minute'
    WHERE usuario_id = p_usuario;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_identificador_tecnico, acao, entidade, entidade_id, resultado, escopo, empresa_id, depois)
    VALUES (gen_random_uuid(), 'SISTEMA', 'korus.convites.smtp', CASE WHEN p_enviado THEN 'ENVIAR_CONVITE' ELSE 'FALHAR_ENVIO_CONVITE' END,
      'USUARIO', u.id, CASE WHEN p_enviado THEN 'SUCESSO' ELSE 'FALHA' END, 'ADMINISTRATIVO', u.empresa_id,
      jsonb_build_object('confirmadoPeloSmtp', p_enviado));
  RETURN true;
END $$;

CREATE FUNCTION public.korus_convite_ativar(p_token_hash TEXT, p_senha_hash TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; c public.convites_administrador%ROWTYPE; v_usuario UUID; v_agora TIMESTAMPTZ(3);
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' OR p_senha_hash IS NULL
    OR p_senha_hash !~ '^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$' THEN RETURN false; END IF;
  SELECT usuario_id INTO v_usuario FROM public.convites_administrador WHERE token_hash = p_token_hash;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO u FROM public.usuarios WHERE id = v_usuario FOR UPDATE;
  SELECT * INTO c FROM public.convites_administrador WHERE usuario_id = v_usuario FOR UPDATE;
  v_agora := clock_timestamp();
  IF c.token_hash IS DISTINCT FROM p_token_hash OR c.consumido_em IS NOT NULL OR c.expira_em <= v_agora
    OR u.estado <> 'PENDENTE_ATIVACAO' OR u.habilitada OR u.perfil <> 'ADMINISTRADOR'
    OR NOT EXISTS (SELECT 1 FROM public.empresas WHERE id = u.empresa_id AND status = 'ATIVA') THEN RETURN false; END IF;
  INSERT INTO public.usuario_credenciais(id, usuario_id, senha_hash, algoritmo, atualizada_em)
    VALUES (gen_random_uuid(), u.id, p_senha_hash, 'scrypt', v_agora);
  UPDATE public.usuarios SET estado = 'ATIVA', habilitada = true, updated_at = v_agora WHERE id = u.id;
  UPDATE public.convites_administrador SET estado = 'CONSUMIDO', consumido_em = v_agora WHERE usuario_id = u.id;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade, entidade_id, resultado, escopo, empresa_id, antes, depois)
    VALUES (gen_random_uuid(), 'USUARIO', u.id, 'ATIVAR_ADMINISTRADOR', 'USUARIO', u.id, 'SUCESSO', 'ADMINISTRATIVO', u.empresa_id,
      '{"estado":"PENDENTE_ATIVACAO","habilitada":false}', '{"estado":"ATIVA","habilitada":true}');
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.korus_admin_criar_administrador(UUID, TEXT, TEXT), public.korus_admin_solicitar_convite(UUID),
  public.korus_convite_limitar(TEXT), public.korus_convite_obter_entrega(TEXT),
  public.korus_convite_concluir_entrega(UUID, UUID, BOOLEAN), public.korus_convite_ativar(TEXT, TEXT) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_admin_criar_administrador(UUID, TEXT, TEXT), public.korus_admin_solicitar_convite(UUID),
  public.korus_convite_limitar(TEXT), public.korus_convite_obter_entrega(TEXT),
  public.korus_convite_concluir_entrega(UUID, UUID, BOOLEAN), public.korus_convite_ativar(TEXT, TEXT) TO korus_runtime;

COMMIT;
