BEGIN;

-- A filial do cadastro pode mudar e administradores não precisam de filial própria.
-- A autorização para o nome decorre da participação no caixa consultado.
CREATE FUNCTION public.korus_caixa_nomes_responsaveis(p_caixa UUID)
RETURNS TABLE ("atorUsuarioId" UUID, nome TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_empresa UUID := NULLIF(current_setting('app.current_empresa_id', true), '')::UUID;
  v_filial UUID := NULLIF(current_setting('app.current_filial_id', true), '')::UUID;
BEGIN
  IF v_empresa IS NULL OR v_filial IS NULL
     OR current_setting('app.current_perfil', true) IS DISTINCT FROM 'ADMINISTRADOR'
     OR current_setting('app.current_access', true) IS DISTINCT FROM 'READ_WRITE'
     OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
    RAISE EXCEPTION 'Contexto não autorizado para consultar responsáveis do caixa.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    SELECT atores.ator_usuario_id, u.nome::TEXT
      FROM (
        SELECT DISTINCT m.ator_usuario_id
          FROM public.caixa_movimentos m
         WHERE m.empresa_id = v_empresa AND m.filial_id = v_filial
           AND m.caixa_id = p_caixa
      ) atores
      JOIN public.usuarios u ON u.id = atores.ator_usuario_id AND u.empresa_id = v_empresa;
END;
$$;

REVOKE ALL ON FUNCTION public.korus_caixa_nomes_responsaveis(UUID) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_caixa_nomes_responsaveis(UUID) TO korus_runtime;

COMMIT;
