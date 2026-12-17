BEGIN;

-- Projeção mínima dos responsáveis já vinculados a vendas da filial autorizada.
-- Não concede consulta geral ao cadastro de usuários nem altera suas políticas RLS.
CREATE FUNCTION public.korus_vendas_nomes_responsaveis()
RETURNS TABLE ("usuarioId" UUID, nome TEXT)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_empresa UUID := NULLIF(current_setting('app.current_empresa_id', true), '')::UUID;
  v_filial UUID := NULLIF(current_setting('app.current_filial_id', true), '')::UUID;
BEGIN
  IF v_empresa IS NULL OR v_filial IS NULL
     OR current_setting('app.current_perfil', true) NOT IN ('ADMINISTRADOR', 'OPERACIONAL')
     OR current_setting('app.current_access', true) IS DISTINCT FROM 'READ_WRITE'
     OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
    RAISE EXCEPTION 'Contexto não autorizado para consultar responsáveis de vendas.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT atores.usuario_id, u.nome::TEXT
    FROM (
      SELECT v.vendedor_id AS usuario_id FROM public.vendas v
      WHERE v.empresa_id = v_empresa AND v.filial_id = v_filial
      UNION
      SELECT c.ator_usuario_id FROM public.chaves_vendas c
      WHERE c.empresa_id = v_empresa AND c.filial_id = v_filial
    ) atores
    JOIN public.usuarios u ON u.id = atores.usuario_id AND u.empresa_id = v_empresa;
END;
$$;
REVOKE ALL ON FUNCTION public.korus_vendas_nomes_responsaveis() FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_vendas_nomes_responsaveis() TO korus_runtime;

COMMIT;
