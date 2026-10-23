BEGIN;

-- Account mutations lock actor and target in a consistent UUID order before
-- the existing context function acquires its principal lock. The target only
-- selects a lock; the authenticated actor still defines authorization.
CREATE FUNCTION public.korus_admin_contexto(p_usuario UUID, p_conta UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.usuarios u
    WHERE u.id = p_usuario AND u.perfil = 'SUPER_ADMIN'
      AND u.estado = 'ATIVA' AND u.habilitada
      AND u.empresa_id IS NULL AND u.filial_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Acesso administrativo necessário' USING ERRCODE = 'K0403';
  END IF;
  IF p_conta IS NULL THEN
    RAISE EXCEPTION 'Identificador inválido' USING ERRCODE = 'K0400';
  END IF;
  IF p_usuario = p_conta THEN
    RAISE EXCEPTION 'Autobloqueio não permitido' USING ERRCODE = 'K0409';
  END IF;

  FOR v_id IN SELECT u.id FROM public.usuarios u
    WHERE u.id IN (p_usuario, p_conta) ORDER BY u.id
  LOOP
    IF v_id = p_usuario THEN
      -- Preserve the existing shared principal lock: unrelated administrative
      -- reads/company mutations must not wait on an unnecessary actor update.
      PERFORM 1 FROM public.usuarios WHERE id = v_id FOR SHARE;
    ELSE
      PERFORM 1 FROM public.usuarios WHERE id = v_id FOR UPDATE;
    END IF;
  END LOOP;

  -- Revalidate after waiting: a concurrent administrator may have blocked
  -- this actor. Both locks remain until mutation and audit commit/rollback.
  PERFORM public.korus_admin_contexto(p_usuario);
END;
$$;

REVOKE ALL ON FUNCTION public.korus_admin_contexto(UUID, UUID) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_admin_contexto(UUID, UUID) TO korus_runtime;

COMMIT;
