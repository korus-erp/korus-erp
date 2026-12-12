BEGIN;

-- Text minimization is additional protection; explicit projections remain mandatory.
-- No existing event is updated, deleted or anonymized by this migration.
CREATE FUNCTION public.korus_auditoria_texto(p_texto TEXT) RETURNS TEXT
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = pg_catalog, pg_temp AS $$
DECLARE t TEXT := p_texto;
BEGIN
  t := regexp_replace(t, '\m(senha|password|token|cookie|authorization|segredo|secret|api[_ -]?key|cvv|cvc)[[:space:]]*[:=][[:space:]]*[^[:space:],;]+', '[SEGREDO OMITIDO]', 'gi');
  t := regexp_replace(t, '[A-Z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}', '[EMAIL OMITIDO]', 'gi');
  t := regexp_replace(t, '\m[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}\M', '[CPF OMITIDO]', 'g');
  t := regexp_replace(t, '(?<![[:alnum:]_-])(\+?55[ .-]?)?\(?[0-9]{2}\)?[ .-]?[0-9]{4,5}[ .-][0-9]{4}(?![[:alnum:]_-])', '[TELEFONE OMITIDO]', 'g');
  t := regexp_replace(t, '(?<![[:alnum:]_-])[0-9]{10,11}(?![[:alnum:]_-])', '[DADO PESSOAL OMITIDO]', 'g');
  t := regexp_replace(t, '(?<![[:alnum:]_-])[0-9]{15,19}(?![[:alnum:]_-])', '[IDENTIFICADOR OMITIDO]', 'g');
  RETURN t;
END $$;
REVOKE ALL ON FUNCTION public.korus_auditoria_texto(TEXT) FROM PUBLIC, korus_runtime;
CREATE OR REPLACE FUNCTION public.korus_operacional_criar(p_nome TEXT, p_email TEXT) RETURNS JSONB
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
      'SUCESSO', 'OPERACIONAL', u.empresa_id, u.filial_id, jsonb_build_object('estado', u.estado, 'habilitada', u.habilitada));
  RETURN public.korus_operacional_json(u);
EXCEPTION WHEN unique_violation THEN
  GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
  IF v_constraint = 'usuarios_email_key' THEN RAISE EXCEPTION 'Cadastro indisponível' USING ERRCODE = 'K0409'; END IF;
  RAISE;
END $$;

CREATE OR REPLACE FUNCTION public.korus_operacional_editar(p_usuario UUID, p_nome TEXT, p_email TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; v_antes JSONB; v_constraint TEXT; v_nome_alterado BOOLEAN; v_email_alterado BOOLEAN;
BEGIN
  PERFORM public.korus_operacional_contexto(p_usuario);
  SELECT * INTO u FROM public.usuarios WHERE id = p_usuario AND perfil = 'OPERACIONAL'
    AND empresa_id = current_setting('app.current_empresa_id')::UUID AND filial_id = current_setting('app.current_filial_id')::UUID;
  IF NOT FOUND THEN RAISE EXCEPTION 'Usuário não encontrado' USING ERRCODE = 'K0404'; END IF;
  IF p_nome IS NULL OR length(btrim(p_nome)) NOT BETWEEN 1 AND 200 OR p_email IS NULL OR length(p_email) > 254
    OR p_email !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$'
  THEN RAISE EXCEPTION 'Cadastro inválido' USING ERRCODE = 'K0400'; END IF;
  v_antes := jsonb_build_object('estado', u.estado, 'habilitada', u.habilitada);
  v_nome_alterado := u.nome IS DISTINCT FROM btrim(p_nome);
  v_email_alterado := u.email IS DISTINCT FROM btrim(p_email);
  IF u.email IS DISTINCT FROM btrim(p_email) THEN
    -- Invalidate tokens and in-flight acknowledgments issued to the old address.
    UPDATE public.convites_administrador SET estado = 'SOLICITADO', token_hash = NULL, expira_em = NULL,
      tentativa_id = NULL, lease_ate = NULL, enviado_em = NULL, proxima_tentativa_em = clock_timestamp()
      WHERE usuario_id = u.id AND estado <> 'CONSUMIDO';
  END IF;
  UPDATE public.usuarios SET nome = btrim(p_nome), email = btrim(p_email), updated_at = clock_timestamp() WHERE id = u.id RETURNING * INTO u;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade, entidade_id, resultado, escopo, empresa_id, filial_id, antes, depois)
    VALUES (gen_random_uuid(), 'USUARIO', current_setting('app.current_usuario_id')::UUID, 'EDITAR_OPERACIONAL', 'USUARIO', u.id,
      'SUCESSO', 'OPERACIONAL', u.empresa_id, u.filial_id, v_antes, jsonb_build_object('estado', u.estado, 'habilitada', u.habilitada,
        'nomeAlterado', v_nome_alterado, 'emailAlterado', v_email_alterado));
  RETURN public.korus_operacional_json(u);
EXCEPTION WHEN unique_violation THEN
  GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
  IF v_constraint = 'usuarios_email_key' THEN RAISE EXCEPTION 'Cadastro indisponível' USING ERRCODE = 'K0409'; END IF;
  RAISE;
END $$;

CREATE OR REPLACE FUNCTION public.korus_operacional_alterar_estado(p_usuario UUID, p_estado TEXT, p_justificativa TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; v_antes JSONB;
BEGIN
  PERFORM public.korus_operacional_contexto(p_usuario);
  IF p_estado IS NULL OR p_estado NOT IN ('ATIVA', 'BLOQUEADA')
    OR p_justificativa IS NULL OR p_justificativa !~ '[^[:space:]]'
  THEN RAISE EXCEPTION 'Dados inválidos' USING ERRCODE = 'K0400'; END IF;
  SELECT * INTO u FROM public.usuarios WHERE id = p_usuario AND perfil = 'OPERACIONAL'
    AND empresa_id = current_setting('app.current_empresa_id')::UUID
    AND filial_id = current_setting('app.current_filial_id')::UUID;
  IF NOT FOUND THEN RAISE EXCEPTION 'Usuário não encontrado' USING ERRCODE = 'K0404'; END IF;
  IF (p_estado = 'BLOQUEADA' AND u.estado <> 'ATIVA') OR (p_estado = 'ATIVA' AND u.estado <> 'BLOQUEADA')
  THEN RAISE EXCEPTION 'Transição inválida' USING ERRCODE = 'K0409'; END IF;
  v_antes := jsonb_build_object('estado', u.estado, 'habilitada', u.habilitada);
  -- Existing trigger revokes sessions. Preserve habilitada and never restore
  -- old sessions when unblocking; audit failures roll back this update too.
  UPDATE public.usuarios SET estado = p_estado::public.usuario_estado, updated_at = clock_timestamp()
    WHERE id = u.id RETURNING * INTO u;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade, entidade_id,
    resultado, escopo, empresa_id, filial_id, antes, depois)
  VALUES (gen_random_uuid(), 'USUARIO', current_setting('app.current_usuario_id')::UUID,
    CASE WHEN p_estado = 'BLOQUEADA' THEN 'BLOQUEAR_CONTA' ELSE 'DESBLOQUEAR_CONTA' END,
    'USUARIO', u.id, 'SUCESSO', 'OPERACIONAL', u.empresa_id, u.filial_id, v_antes,
    jsonb_build_object('estado', u.estado, 'habilitada', u.habilitada, 'justificativa', public.korus_auditoria_texto(btrim(p_justificativa))));
  RETURN public.korus_operacional_json(u);
END $$;

CREATE OR REPLACE FUNCTION public.korus_operacional_historico_bloqueios(p_usuario UUID, p_pagina INTEGER, p_limite INTEGER)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_empresa UUID := NULLIF(current_setting('app.current_empresa_id', true), '')::UUID;
  v_filial UUID := NULLIF(current_setting('app.current_filial_id', true), '')::UUID;
  v_ator UUID := NULLIF(current_setting('app.current_usuario_id', true), '')::UUID;
  v_total BIGINT; v_itens JSONB;
BEGIN
  IF current_setting('app.current_perfil', true) IS DISTINCT FROM 'ADMINISTRADOR'
    OR current_setting('app.current_access', true) IS DISTINCT FROM 'READ_WRITE'
    OR public.korus_authorization_contexto_valido(v_ator, 'ADMINISTRADOR', v_empresa, v_filial, 'READ_WRITE') IS NOT TRUE
  THEN RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403'; END IF;
  IF p_pagina IS NULL OR p_pagina NOT BETWEEN 1 AND 100000 OR p_limite IS NULL OR p_limite NOT BETWEEN 1 AND 100
  THEN RAISE EXCEPTION 'Paginação inválida' USING ERRCODE = 'K0400'; END IF;
  PERFORM 1 FROM public.usuarios WHERE id = p_usuario AND empresa_id = v_empresa AND filial_id = v_filial AND perfil = 'OPERACIONAL';
  IF NOT FOUND THEN RAISE EXCEPTION 'Usuário não encontrado' USING ERRCODE = 'K0404'; END IF;

  SELECT count(*) INTO v_total FROM public.eventos_auditoria e
    WHERE e.empresa_id = v_empresa AND e.filial_id = v_filial AND e.entidade_id = p_usuario
      AND e.entidade = 'USUARIO' AND e.escopo = 'OPERACIONAL' AND e.resultado = 'SUCESSO'
      AND e.acao IN ('BLOQUEAR_CONTA', 'DESBLOQUEAR_CONTA');
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', q.id, 'acao', q.acao, 'motivo', q.motivo,
    'responsavel', q.responsavel, 'ocorridoEm', q.ocorrido_em) ORDER BY q.ocorrido_em DESC, q.id DESC), '[]'::JSONB)
  INTO v_itens FROM (
    SELECT e.id, e.acao, public.korus_auditoria_texto(e.depois->>'justificativa') AS motivo, COALESCE(a.nome, 'Usuário indisponível') AS responsavel, e.ocorrido_em
    FROM public.eventos_auditoria e LEFT JOIN public.usuarios a ON a.id = e.ator_usuario_id
    WHERE e.empresa_id = v_empresa AND e.filial_id = v_filial AND e.entidade_id = p_usuario
      AND e.entidade = 'USUARIO' AND e.escopo = 'OPERACIONAL' AND e.resultado = 'SUCESSO'
      AND e.acao IN ('BLOQUEAR_CONTA', 'DESBLOQUEAR_CONTA')
    ORDER BY e.ocorrido_em DESC, e.id DESC LIMIT p_limite OFFSET (p_pagina - 1)::BIGINT * p_limite
  ) q;
  RETURN jsonb_build_object('empresaId', v_empresa, 'filialId', v_filial, 'usuarioId', p_usuario,
    'itens', v_itens, 'total', v_total, 'pagina', p_pagina, 'limite', p_limite);
END $$;

CREATE OR REPLACE FUNCTION public.korus_conta_nome(sessao text, novo text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE titular uuid := public.korus_conta_titular(sessao); anterior text;
BEGIN
  IF titular IS NULL THEN RETURN 401; END IF;
  IF novo IS NULL OR length(btrim(novo)) NOT BETWEEN 1 AND 200 THEN RETURN 400; END IF;
  SELECT nome INTO anterior FROM public.usuarios WHERE id=titular;
  IF anterior <> novo THEN
    UPDATE public.usuarios SET nome=novo,updated_at=clock_timestamp() WHERE id=titular;
    PERFORM public.korus_conta_auditar(titular,'ALTERAR_PROPRIO_NOME',NULL,jsonb_build_object('nomeAlterado',true));
  END IF;
  RETURN 200;
END $$;

-- CREATE OR REPLACE preserves owners, existing grants and SECURITY DEFINER.
-- korus_operacional_json remains the full authorized management contract.
COMMIT;
