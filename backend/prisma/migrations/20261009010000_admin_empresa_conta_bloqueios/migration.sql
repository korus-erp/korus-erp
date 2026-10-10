BEGIN;

CREATE FUNCTION public.korus_admin_alterar_status_empresa(
  p_id UUID,
  p_status TEXT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE e public.empresas%ROWTYPE;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('ATIVA', 'BLOQUEADA') THEN
    RAISE EXCEPTION 'Status inválido' USING ERRCODE = 'K0400';
  END IF;
  SELECT * INTO e FROM public.empresas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Empresa não encontrada' USING ERRCODE = 'K0404';
  END IF;
  IF e.status::TEXT = p_status THEN
    RAISE EXCEPTION 'Empresa já está nesse estado' USING ERRCODE = 'K0409';
  END IF;
  UPDATE public.empresas
    SET status = p_status::public.empresa_status, updated_at = CURRENT_TIMESTAMP
    WHERE id = p_id RETURNING * INTO e;
  RETURN public.korus_admin_empresa_json(e);
END;
$$;

CREATE FUNCTION public.korus_admin_alterar_estado_conta(
  p_id UUID,
  p_estado TEXT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u public.usuarios%ROWTYPE; v_estado_anterior public.usuario_estado;
  v_habilitada_anterior BOOLEAN; v_empresa_id UUID;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403';
  END IF;
  IF p_estado IS NULL OR p_estado NOT IN ('ATIVA', 'BLOQUEADA') THEN
    RAISE EXCEPTION 'Estado inválido' USING ERRCODE = 'K0400';
  END IF;
  SELECT * INTO u FROM public.usuarios WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conta não encontrada' USING ERRCODE = 'K0404';
  END IF;
  IF (p_estado = 'BLOQUEADA' AND u.estado <> 'ATIVA')
     OR (p_estado = 'ATIVA' AND u.estado <> 'BLOQUEADA') THEN
    RAISE EXCEPTION 'Transição de conta inválida' USING ERRCODE = 'K0409';
  END IF;
  v_estado_anterior := u.estado;
  v_habilitada_anterior := u.habilitada;
  v_empresa_id := u.empresa_id;
  UPDATE public.usuarios
    SET estado = p_estado::public.usuario_estado, updated_at = CURRENT_TIMESTAMP
    WHERE id = p_id RETURNING * INTO u;
  RETURN jsonb_build_object(
    'id', u.id,
    'empresaId', v_empresa_id,
    'antes', jsonb_build_object(
      'estado', v_estado_anterior,
      'habilitada', v_habilitada_anterior
    ),
    'depois', jsonb_build_object(
      'estado', u.estado,
      'habilitada', u.habilitada
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.korus_admin_alterar_status_empresa(UUID, TEXT),
  public.korus_admin_alterar_estado_conta(UUID, TEXT) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_admin_alterar_status_empresa(UUID, TEXT),
  public.korus_admin_alterar_estado_conta(UUID, TEXT) TO korus_runtime;

DROP POLICY eventos_auditoria_empresa_admin_insert ON public.eventos_auditoria;
CREATE POLICY eventos_auditoria_empresa_admin_insert ON public.eventos_auditoria
  FOR INSERT TO korus_runtime WITH CHECK (
    (SELECT public.korus_admin_autorizado())
    AND ator_tipo = 'USUARIO'
    AND ator_usuario_id = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
    AND escopo = 'ADMINISTRATIVO'
    AND filial_id IS NULL
    AND resultado = 'SUCESSO'
    AND (
      (
        entidade = 'EMPRESA'
        AND entidade_id = empresa_id
        AND acao IN (
          'CRIAR_EMPRESA', 'EDITAR_EMPRESA',
          'BLOQUEAR_EMPRESA', 'DESBLOQUEAR_EMPRESA'
        )
      )
      OR (
        entidade = 'USUARIO'
        AND acao IN ('BLOQUEAR_CONTA', 'DESBLOQUEAR_CONTA')
      )
    )
  );

COMMIT;