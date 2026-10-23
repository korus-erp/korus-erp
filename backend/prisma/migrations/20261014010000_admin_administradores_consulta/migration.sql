BEGIN;

-- Fixed administrative reads run as the migrator, whose explicit RLS policy
-- permits the projection. The runtime keeps its existing tenant RLS boundary.
CREATE FUNCTION public.korus_admin_listar_administradores(
  p_empresa UUID, p_pagina INTEGER, p_limite INTEGER
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE resultado JSONB;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403';
  END IF;
  IF p_empresa IS NULL OR p_pagina IS NULL OR p_pagina < 1 OR p_pagina > 100000
    OR p_limite IS NULL OR p_limite < 1 OR p_limite > 100 THEN
    RAISE EXCEPTION 'Busca inválida' USING ERRCODE = 'K0400';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.empresas WHERE id = p_empresa) THEN
    RAISE EXCEPTION 'Empresa não encontrada' USING ERRCODE = 'K0404';
  END IF;

  -- Count and page share one statement snapshot. Filtering happens before
  -- ordering and pagination, including the ADMINISTRADOR profile check.
  WITH filtrados AS MATERIALIZED (
    SELECT u.id, u.nome, u.email, u.empresa_id, u.estado, u.habilitada,
      u.created_at, u.updated_at
    FROM public.usuarios u
    WHERE u.empresa_id = p_empresa AND u.perfil = 'ADMINISTRADOR'
  ), pagina AS (
    SELECT * FROM filtrados
    ORDER BY created_at DESC, id DESC
    LIMIT p_limite OFFSET (p_pagina - 1) * p_limite
  )
  SELECT jsonb_build_object(
    'itens', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', p.id, 'nome', p.nome, 'email', p.email,
      'empresaId', p.empresa_id, 'estado', p.estado,
      'habilitada', p.habilitada, 'createdAt', p.created_at,
      'updatedAt', p.updated_at
    ) ORDER BY p.created_at DESC, p.id DESC) FROM pagina p), '[]'::JSONB),
    'total', (SELECT count(*) FROM filtrados)
  ) INTO resultado;
  RETURN resultado;
END $$;

CREATE FUNCTION public.korus_admin_consultar_administrador(
  p_empresa UUID, p_usuario UUID
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE u RECORD;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403';
  END IF;
  IF p_empresa IS NULL OR p_usuario IS NULL THEN
    RAISE EXCEPTION 'Identificador inválido' USING ERRCODE = 'K0400';
  END IF;
  SELECT id, nome, email, empresa_id, estado, habilitada, created_at, updated_at
    INTO u FROM public.usuarios
    WHERE id = p_usuario AND empresa_id = p_empresa AND perfil = 'ADMINISTRADOR';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Administrador não encontrado' USING ERRCODE = 'K0404';
  END IF;
  RETURN jsonb_build_object(
    'id', u.id, 'nome', u.nome, 'email', u.email,
    'empresaId', u.empresa_id, 'estado', u.estado,
    'habilitada', u.habilitada, 'createdAt', u.created_at,
    'updatedAt', u.updated_at
  );
END $$;

REVOKE ALL ON FUNCTION public.korus_admin_listar_administradores(UUID, INTEGER, INTEGER),
  public.korus_admin_consultar_administrador(UUID, UUID) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_admin_listar_administradores(UUID, INTEGER, INTEGER),
  public.korus_admin_consultar_administrador(UUID, UUID) TO korus_runtime;

COMMIT;
