BEGIN;

-- Preserve tenant/branch grants: this narrow command validates the principal,
-- locks actor/target using the existing order and audits in the same transaction.
CREATE FUNCTION public.korus_operacional_alterar_estado(p_usuario UUID, p_estado TEXT, p_justificativa TEXT)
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
    jsonb_build_object('estado', u.estado, 'habilitada', u.habilitada, 'justificativa', btrim(p_justificativa)));
  RETURN public.korus_operacional_json(u);
END $$;

REVOKE ALL ON FUNCTION public.korus_operacional_alterar_estado(UUID, TEXT, TEXT) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_operacional_alterar_estado(UUID, TEXT, TEXT) TO korus_runtime;

-- Global account management continues for administrative accounts only.
CREATE OR REPLACE FUNCTION public.korus_admin_alterar_estado_conta(p_id UUID, p_estado TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; v_antes JSONB;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403';
  END IF;
  IF p_estado IS NULL OR p_estado NOT IN ('ATIVA', 'BLOQUEADA') THEN
    RAISE EXCEPTION 'Estado inválido' USING ERRCODE = 'K0400';
  END IF;
  SELECT * INTO u FROM public.usuarios WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conta não encontrada' USING ERRCODE = 'K0404'; END IF;
  IF u.perfil = 'OPERACIONAL' THEN RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403'; END IF;
  IF (p_estado = 'BLOQUEADA' AND u.estado <> 'ATIVA') OR (p_estado = 'ATIVA' AND u.estado <> 'BLOQUEADA') THEN
    RAISE EXCEPTION 'Transição de conta inválida' USING ERRCODE = 'K0409';
  END IF;
  v_antes := jsonb_build_object('estado', u.estado, 'habilitada', u.habilitada);
  UPDATE public.usuarios SET estado = p_estado::public.usuario_estado, updated_at = CURRENT_TIMESTAMP
    WHERE id = p_id RETURNING * INTO u;
  RETURN jsonb_build_object('id', u.id, 'empresaId', u.empresa_id, 'antes', v_antes,
    'depois', jsonb_build_object('estado', u.estado, 'habilitada', u.habilitada));
END $$;

COMMIT;
