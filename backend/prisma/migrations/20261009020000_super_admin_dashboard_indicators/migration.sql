BEGIN;

CREATE FUNCTION public.korus_admin_dashboard_indicadores() RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE resultado JSONB;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403';
  END IF;

  WITH empresas AS (
    SELECT count(*) AS cadastradas,
      count(*) FILTER (WHERE status = 'ATIVA') AS ativas,
      count(*) FILTER (WHERE status = 'BLOQUEADA') AS bloqueadas
    FROM public.empresas
  ), usuarios AS (
    SELECT count(*) FILTER (WHERE habilitada) AS habilitados
    FROM public.usuarios
  ), filiais AS (
    SELECT count(*) FILTER (WHERE ativa) AS ativas
    FROM public.filiais
  )
  SELECT jsonb_build_object(
    'empresasCadastradas', empresas.cadastradas,
    'empresasAtivas', empresas.ativas,
    'empresasBloqueadas', empresas.bloqueadas,
    'usuariosHabilitados', usuarios.habilitados,
    'filiaisAtivas', filiais.ativas
  ) INTO resultado
  FROM empresas CROSS JOIN usuarios CROSS JOIN filiais;

  RETURN resultado;
END $$;

REVOKE ALL ON FUNCTION public.korus_admin_dashboard_indicadores() FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_admin_dashboard_indicadores() TO korus_runtime;

COMMIT;