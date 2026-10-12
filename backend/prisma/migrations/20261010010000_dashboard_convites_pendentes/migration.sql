BEGIN;

CREATE OR REPLACE FUNCTION public.korus_admin_dashboard_indicadores() RETURNS JSONB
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
  ), convites AS (
    SELECT count(*) AS pendentes
    FROM public.convites_administrador
    WHERE estado IN ('SOLICITADO', 'PROCESSANDO')
      OR (estado = 'ENVIADO' AND expira_em > clock_timestamp())
  )
  SELECT jsonb_build_object(
    'empresasCadastradas', empresas.cadastradas,
    'empresasAtivas', empresas.ativas,
    'empresasBloqueadas', empresas.bloqueadas,
    'usuariosHabilitados', usuarios.habilitados,
    'filiaisAtivas', filiais.ativas,
    'convitesPendentes', convites.pendentes
  ) INTO resultado
  FROM empresas CROSS JOIN usuarios CROSS JOIN filiais CROSS JOIN convites;

  RETURN resultado;
END $$;

COMMIT;
