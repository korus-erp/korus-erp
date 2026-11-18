BEGIN;

-- A apresentação é obtida somente depois da validação do token opaco.
-- Não oferece consulta de nome por identificador arbitrário de usuário.
CREATE FUNCTION public.korus_auth_validar_com_nome(p_token_hash TEXT, p_logout BOOLEAN)
RETURNS TABLE(usuario_id UUID, perfil TEXT, empresa_id UUID, filial_id UUID, usuario_nome TEXT)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
  SELECT identidade.usuario_id, identidade.perfil, identidade.empresa_id,
         identidade.filial_id, usuario.nome
  FROM public.korus_auth_validar(p_token_hash, p_logout) AS identidade
  JOIN public.usuarios AS usuario ON usuario.id = identidade.usuario_id
$$;

REVOKE ALL ON FUNCTION public.korus_auth_validar_com_nome(TEXT, BOOLEAN) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_auth_validar_com_nome(TEXT, BOOLEAN) TO korus_runtime;

COMMIT;
