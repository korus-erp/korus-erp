BEGIN;

-- Narrow administrative commands; existing tenant/branch RLS and table grants
-- stay unchanged. User locks serialize edits, transfers, invitations and login.
CREATE FUNCTION public.korus_operacional_contexto(p_alvo UUID DEFAULT NULL, p_destino UUID DEFAULT NULL) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_empresa UUID := NULLIF(current_setting('app.current_empresa_id', true), '')::UUID;
  v_ator UUID := NULLIF(current_setting('app.current_usuario_id', true), '')::UUID;
  v_filial UUID := NULLIF(current_setting('app.current_filial_id', true), '')::UUID; v_id UUID;
BEGIN
  IF current_setting('app.current_perfil', true) IS DISTINCT FROM 'ADMINISTRADOR'
    OR current_setting('app.current_access', true) IS DISTINCT FROM 'READ_WRITE'
    OR public.korus_authorization_contexto_valido(v_ator, 'ADMINISTRADOR', v_empresa, v_filial, 'READ_WRITE') IS NOT TRUE
  THEN RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403'; END IF;
  -- Branches first, then company, then users: branch inactivation also locks
  -- the company in a deferred constraint trigger. Never hold its lock while
  -- waiting for a branch. Company blocking does not acquire branch locks.
  PERFORM 1 FROM public.filiais WHERE empresa_id = v_empresa AND id IN (v_filial, p_destino) ORDER BY id FOR SHARE;
  PERFORM 1 FROM public.empresas WHERE id = v_empresa AND status = 'ATIVA' FOR SHARE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403'; END IF;
  FOR v_id IN SELECT id FROM public.usuarios WHERE id = v_ator OR (id = p_alvo AND empresa_id = v_empresa AND perfil = 'OPERACIONAL') ORDER BY id LOOP
    IF v_id = v_ator THEN
      PERFORM 1 FROM public.usuarios WHERE id = v_id FOR SHARE;
    ELSE
      PERFORM 1 FROM public.usuarios WHERE id = v_id FOR UPDATE NOWAIT;
    END IF;
  END LOOP;
  PERFORM 1 FROM public.filiais WHERE id = v_filial AND empresa_id = v_empresa AND ativa FOR SHARE;
  IF NOT FOUND OR public.korus_authorization_contexto_valido(v_ator, 'ADMINISTRADOR', v_empresa, v_filial, 'READ_WRITE') IS NOT TRUE
  THEN RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403'; END IF;
EXCEPTION WHEN lock_not_available THEN
  -- Existing company/branch commands use different lock orders. Fail safely
  -- instead of waiting on their company/user locks while holding branches.
  RAISE EXCEPTION 'Operação concorrente; tente novamente' USING ERRCODE = 'K0409';
END $$;

CREATE FUNCTION public.korus_operacional_json(u public.usuarios) RETURNS JSONB
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object('id', u.id, 'nome', u.nome, 'email', u.email,
    'empresaId', u.empresa_id, 'filialId', u.filial_id, 'estado', u.estado, 'habilitada', u.habilitada)
$$;

CREATE FUNCTION public.korus_operacional_criar(p_nome TEXT, p_email TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; v_constraint TEXT;
BEGIN
  PERFORM public.korus_operacional_contexto();
  IF p_nome IS NULL OR length(btrim(p_nome)) NOT BETWEEN 1 AND 200 OR p_email IS NULL OR length(p_email) > 254
    OR p_email !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$'
  THEN RAISE EXCEPTION 'Cadastro inválido' USING ERRCODE = 'K0400'; END IF;
  INSERT INTO public.usuarios(id, nome, email, perfil, empresa_id, filial_id, updated_at)
    VALUES (gen_random_uuid(), btrim(p_nome), btrim(p_email), 'OPERACIONAL',
      current_setting('app.current_empresa_id')::UUID, current_setting('app.current_filial_id')::UUID, clock_timestamp()) RETURNING * INTO u;
  INSERT INTO public.usuario_filial_historico(id, usuario_id, empresa_id, filial_id)
    VALUES (gen_random_uuid(), u.id, u.empresa_id, u.filial_id);
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id, depois)
    VALUES (gen_random_uuid(), 'USUARIO', current_setting('app.current_usuario_id')::UUID, 'CRIAR_OPERACIONAL', 'USUARIO', u.id,
      'SUCESSO', 'OPERACIONAL', u.empresa_id, u.filial_id, public.korus_operacional_json(u));
  RETURN public.korus_operacional_json(u);
EXCEPTION WHEN unique_violation THEN
  GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
  IF v_constraint = 'usuarios_email_key' THEN RAISE EXCEPTION 'Cadastro indisponível' USING ERRCODE = 'K0409'; END IF;
  RAISE;
END $$;

CREATE FUNCTION public.korus_operacional_editar(p_usuario UUID, p_nome TEXT, p_email TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; v_antes JSONB; v_constraint TEXT;
BEGIN
  PERFORM public.korus_operacional_contexto(p_usuario);
  SELECT * INTO u FROM public.usuarios WHERE id = p_usuario AND perfil = 'OPERACIONAL'
    AND empresa_id = current_setting('app.current_empresa_id')::UUID AND filial_id = current_setting('app.current_filial_id')::UUID;
  IF NOT FOUND THEN RAISE EXCEPTION 'Usuário não encontrado' USING ERRCODE = 'K0404'; END IF;
  IF p_nome IS NULL OR length(btrim(p_nome)) NOT BETWEEN 1 AND 200 OR p_email IS NULL OR length(p_email) > 254
    OR p_email !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$'
  THEN RAISE EXCEPTION 'Cadastro inválido' USING ERRCODE = 'K0400'; END IF;
  v_antes := public.korus_operacional_json(u);
  IF u.email IS DISTINCT FROM btrim(p_email) THEN
    -- Invalidate tokens and in-flight acknowledgments issued to the old address.
    UPDATE public.convites_administrador SET estado = 'SOLICITADO', token_hash = NULL, expira_em = NULL,
      tentativa_id = NULL, lease_ate = NULL, enviado_em = NULL, proxima_tentativa_em = clock_timestamp()
      WHERE usuario_id = u.id AND estado <> 'CONSUMIDO';
  END IF;
  UPDATE public.usuarios SET nome = btrim(p_nome), email = btrim(p_email), updated_at = clock_timestamp() WHERE id = u.id RETURNING * INTO u;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id, antes, depois)
    VALUES (gen_random_uuid(), 'USUARIO', current_setting('app.current_usuario_id')::UUID, 'EDITAR_OPERACIONAL', 'USUARIO', u.id,
      'SUCESSO', 'OPERACIONAL', u.empresa_id, u.filial_id, v_antes, public.korus_operacional_json(u));
  RETURN public.korus_operacional_json(u);
EXCEPTION WHEN unique_violation THEN
  GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
  IF v_constraint = 'usuarios_email_key' THEN RAISE EXCEPTION 'Cadastro indisponível' USING ERRCODE = 'K0409'; END IF;
  RAISE;
END $$;

CREATE FUNCTION public.korus_operacional_transferir(p_usuario UUID, p_destino UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; v_origem UUID; v_agora TIMESTAMPTZ(3);
BEGIN
  PERFORM public.korus_operacional_contexto(p_usuario, p_destino);
  SELECT * INTO u FROM public.usuarios WHERE id = p_usuario AND perfil = 'OPERACIONAL'
    AND empresa_id = current_setting('app.current_empresa_id')::UUID;
  IF NOT FOUND THEN RAISE EXCEPTION 'Usuário não encontrado' USING ERRCODE = 'K0404'; END IF;
  IF p_destino IS NULL OR p_destino = u.filial_id THEN RAISE EXCEPTION 'Destino inválido' USING ERRCODE = 'K0409'; END IF;
  PERFORM 1 FROM public.filiais WHERE id = p_destino AND empresa_id = u.empresa_id AND ativa FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Destino indisponível' USING ERRCODE = 'K0409'; END IF;
  v_origem := u.filial_id;
  v_agora := clock_timestamp();
  UPDATE public.usuario_filial_historico SET encerrado_em = v_agora WHERE usuario_id = u.id AND encerrado_em IS NULL;
  -- Existing trigger revokes sessions in this transaction, including on rollback.
  UPDATE public.usuarios SET filial_id = p_destino, updated_at = v_agora WHERE id = u.id RETURNING * INTO u;
  INSERT INTO public.usuario_filial_historico(id, usuario_id, empresa_id, filial_id, iniciado_em)
    VALUES (gen_random_uuid(), u.id, u.empresa_id, p_destino, v_agora);
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id, antes, depois)
    VALUES (gen_random_uuid(), 'USUARIO', current_setting('app.current_usuario_id')::UUID, 'TRANSFERIR_OPERACIONAL', 'USUARIO', u.id,
      'SUCESSO', 'OPERACIONAL', u.empresa_id, p_destino, jsonb_build_object('filialId', v_origem), jsonb_build_object('filialId', p_destino));
  RETURN public.korus_operacional_json(u);
END $$;

CREATE FUNCTION public.korus_operacional_solicitar_convite(p_usuario UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; c public.convites_administrador%ROWTYPE;
BEGIN
  PERFORM public.korus_operacional_contexto(p_usuario);
  SELECT * INTO u FROM public.usuarios WHERE id = p_usuario AND perfil = 'OPERACIONAL'
    AND empresa_id = current_setting('app.current_empresa_id')::UUID AND filial_id = current_setting('app.current_filial_id')::UUID;
  IF NOT FOUND THEN RAISE EXCEPTION 'Usuário não encontrado' USING ERRCODE = 'K0404'; END IF;
  IF u.estado <> 'PENDENTE_ATIVACAO' OR u.habilitada THEN RAISE EXCEPTION 'Conta indisponível' USING ERRCODE = 'K0409'; END IF;
  SELECT * INTO c FROM public.convites_administrador WHERE usuario_id = u.id FOR UPDATE;
  IF FOUND AND (c.estado IN ('SOLICITADO', 'PROCESSANDO') OR (c.estado = 'ENVIADO' AND c.expira_em > clock_timestamp())) THEN RETURN; END IF;
  INSERT INTO public.convites_administrador(usuario_id) VALUES (u.id)
    ON CONFLICT (usuario_id) DO UPDATE SET estado = 'SOLICITADO', token_hash = NULL, expira_em = NULL,
      consumido_em = NULL, tentativa_id = NULL, lease_ate = NULL, enviado_em = NULL, proxima_tentativa_em = clock_timestamp();
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id, depois)
    VALUES (gen_random_uuid(), 'USUARIO', current_setting('app.current_usuario_id')::UUID, 'SOLICITAR_CONVITE', 'USUARIO', u.id,
      'SUCESSO', 'OPERACIONAL', u.empresa_id, u.filial_id, '{"estado":"SOLICITADO"}');
END $$;

REVOKE ALL ON FUNCTION public.korus_operacional_contexto(UUID, UUID), public.korus_operacional_json(public.usuarios),
  public.korus_operacional_criar(TEXT, TEXT), public.korus_operacional_editar(UUID, TEXT, TEXT),
  public.korus_operacional_transferir(UUID, UUID), public.korus_operacional_solicitar_convite(UUID) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_operacional_criar(TEXT, TEXT), public.korus_operacional_editar(UUID, TEXT, TEXT),
  public.korus_operacional_transferir(UUID, UUID), public.korus_operacional_solicitar_convite(UUID) TO korus_runtime;


CREATE OR REPLACE FUNCTION public.korus_convite_obter_entrega(p_token_hash TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; c public.convites_administrador%ROWTYPE; v_agora TIMESTAMPTZ(3) := clock_timestamp();
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Hash inválido' USING ERRCODE = 'K0400'; END IF;
  -- Lock order everywhere: user, then invitation. SKIP LOCKED allows workers
  -- to pick different users without holding a DB transaction over SMTP.
  SELECT usuarios.* INTO u FROM public.usuarios usuarios JOIN public.convites_administrador convite ON convite.usuario_id = usuarios.id
    JOIN public.empresas empresa ON empresa.id = usuarios.empresa_id
    WHERE usuarios.estado = 'PENDENTE_ATIVACAO' AND NOT usuarios.habilitada AND (usuarios.perfil = 'ADMINISTRADOR' OR (usuarios.perfil = 'OPERACIONAL' AND EXISTS (SELECT 1 FROM public.filiais f WHERE f.id = usuarios.filial_id AND f.empresa_id = usuarios.empresa_id AND f.ativa))) AND empresa.status = 'ATIVA'
      AND convite.proxima_tentativa_em <= v_agora
      AND (convite.estado = 'SOLICITADO' OR (convite.estado = 'PROCESSANDO' AND convite.lease_ate < v_agora))
    ORDER BY convite.proxima_tentativa_em, usuarios.id LIMIT 1 FOR UPDATE OF usuarios SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.convites_administrador WHERE usuario_id = u.id FOR UPDATE;
  IF c.proxima_tentativa_em > clock_timestamp() OR NOT (c.estado = 'SOLICITADO' OR (c.estado = 'PROCESSANDO' AND c.lease_ate < clock_timestamp())) THEN RETURN NULL; END IF;
  UPDATE public.convites_administrador SET estado = 'PROCESSANDO', token_hash = p_token_hash,
    expira_em = v_agora + INTERVAL '24 hours', tentativa_id = gen_random_uuid(), lease_ate = v_agora + INTERVAL '5 minutes',
    tentativas = tentativas + 1, enviado_em = NULL WHERE usuario_id = u.id RETURNING * INTO c;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_identificador_tecnico, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id, depois)
    VALUES (gen_random_uuid(), 'SISTEMA', 'korus.convites.smtp', 'INICIAR_ENVIO_CONVITE', 'USUARIO', u.id, 'SUCESSO', CASE WHEN u.perfil = 'OPERACIONAL' THEN 'OPERACIONAL' ELSE 'ADMINISTRATIVO' END, u.empresa_id, CASE WHEN u.perfil = 'OPERACIONAL' THEN u.filial_id ELSE NULL END,
      jsonb_build_object('estado', 'PROCESSANDO', 'tentativa', c.tentativas));
  RETURN jsonb_build_object('usuarioId', u.id, 'email', u.email, 'tentativaId', c.tentativa_id);
END $$;

CREATE OR REPLACE FUNCTION public.korus_convite_concluir_entrega(p_usuario UUID, p_tentativa UUID, p_enviado BOOLEAN) RETURNS BOOLEAN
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
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_identificador_tecnico, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id, depois)
    VALUES (gen_random_uuid(), 'SISTEMA', 'korus.convites.smtp', CASE WHEN p_enviado THEN 'ENVIAR_CONVITE' ELSE 'FALHAR_ENVIO_CONVITE' END,
      'USUARIO', u.id, CASE WHEN p_enviado THEN 'SUCESSO' ELSE 'FALHA' END, CASE WHEN u.perfil = 'OPERACIONAL' THEN 'OPERACIONAL' ELSE 'ADMINISTRATIVO' END, u.empresa_id, CASE WHEN u.perfil = 'OPERACIONAL' THEN u.filial_id ELSE NULL END,
      jsonb_build_object('confirmadoPeloSmtp', p_enviado));
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.korus_convite_ativar(p_token_hash TEXT, p_senha_hash TEXT) RETURNS BOOLEAN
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
    OR u.estado <> 'PENDENTE_ATIVACAO' OR u.habilitada OR (u.perfil NOT IN ('ADMINISTRADOR', 'OPERACIONAL') OR (u.perfil = 'OPERACIONAL' AND NOT EXISTS (SELECT 1 FROM public.filiais f WHERE f.id = u.filial_id AND f.empresa_id = u.empresa_id AND f.ativa)))
    OR NOT EXISTS (SELECT 1 FROM public.empresas WHERE id = u.empresa_id AND status = 'ATIVA') THEN RETURN false; END IF;
  INSERT INTO public.usuario_credenciais(id, usuario_id, senha_hash, algoritmo, atualizada_em)
    VALUES (gen_random_uuid(), u.id, p_senha_hash, 'scrypt', v_agora);
  UPDATE public.usuarios SET estado = 'ATIVA', habilitada = true, updated_at = v_agora WHERE id = u.id;
  UPDATE public.convites_administrador SET estado = 'CONSUMIDO', consumido_em = v_agora WHERE usuario_id = u.id;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id, antes, depois)
    VALUES (gen_random_uuid(), 'USUARIO', u.id, CASE WHEN u.perfil = 'OPERACIONAL' THEN 'ATIVAR_OPERACIONAL' ELSE 'ATIVAR_ADMINISTRADOR' END, 'USUARIO', u.id, 'SUCESSO', CASE WHEN u.perfil = 'OPERACIONAL' THEN 'OPERACIONAL' ELSE 'ADMINISTRATIVO' END, u.empresa_id, CASE WHEN u.perfil = 'OPERACIONAL' THEN u.filial_id ELSE NULL END,
      '{"estado":"PENDENTE_ATIVACAO","habilitada":false}', '{"estado":"ATIVA","habilitada":true}');
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.korus_convite_validar(p_token_hash TEXT) RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT p_token_hash IS NOT NULL
    AND p_token_hash ~ '^[0-9a-f]{64}$'
    AND EXISTS (
      SELECT 1
      FROM public.convites_administrador AS c
      JOIN public.usuarios AS u ON u.id = c.usuario_id
      JOIN public.empresas AS e ON e.id = u.empresa_id
      WHERE c.token_hash = p_token_hash
        AND c.consumido_em IS NULL
        AND c.expira_em > clock_timestamp()
        AND u.estado = 'PENDENTE_ATIVACAO'
        AND NOT u.habilitada
        AND (u.perfil = 'ADMINISTRADOR' OR (u.perfil = 'OPERACIONAL' AND EXISTS (SELECT 1 FROM public.filiais f WHERE f.id = u.filial_id AND f.empresa_id = u.empresa_id AND f.ativa)))
        AND e.status = 'ATIVA'
    );
$$;


COMMIT;
