BEGIN;

-- Only the fixed invitation state and the eligibility for a new request leave
-- this privileged function. Tokens, hashes, timestamps and delivery metadata do not.
CREATE FUNCTION public.korus_admin_consultar_convite(
  p_empresa UUID, p_usuario UUID
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE resultado JSONB;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403';
  END IF;
  IF p_empresa IS NULL OR p_usuario IS NULL THEN
    RAISE EXCEPTION 'Identificador inválido' USING ERRCODE = 'K0400';
  END IF;
  SELECT jsonb_build_object(
    'estado', c.estado,
    'podeSolicitar',
      u.estado = 'PENDENTE_ATIVACAO' AND NOT u.habilitada
      AND (c.usuario_id IS NULL OR (c.estado = 'ENVIADO' AND c.expira_em <= clock_timestamp()))
  ) INTO resultado
  FROM public.usuarios u
  LEFT JOIN public.convites_administrador c ON c.usuario_id = u.id
  WHERE u.id = p_usuario AND u.empresa_id = p_empresa AND u.perfil = 'ADMINISTRADOR';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Administrador não encontrado' USING ERRCODE = 'K0404';
  END IF;
  RETURN resultado;
END $$;

REVOKE ALL ON FUNCTION public.korus_admin_consultar_convite(UUID, UUID)
  FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_admin_consultar_convite(UUID, UUID)
  TO korus_runtime;

COMMIT;
