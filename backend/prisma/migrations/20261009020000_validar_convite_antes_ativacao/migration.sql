BEGIN;

-- Public invitation lookup exposes only usability, never account data or token hashes.
-- It neither consumes the token nor changes user state or credentials.
CREATE FUNCTION public.korus_convite_validar(p_token_hash TEXT) RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT p_token_hash IS NOT NULL
    AND p_token_hash ~ '^[0-9a-f]{64}$'
    AND EXISTS (
      SELECT 1
      FROM public.convites_administrador AS c
      JOIN public.usuarios AS u ON u.id = c.usuario_id
      JOIN public.empresas AS e ON e.id = u.empresa_id
      WHERE c.token_hash = p_token_hash
        AND c.consumido_em IS NULL
        AND c.expira_em > clock_timestamp()
        AND u.estado = 'PENDENTE_ATIVACAO'
        AND NOT u.habilitada
        AND u.perfil = 'ADMINISTRADOR'
        AND e.status = 'ATIVA'
    );
$$;

REVOKE ALL ON FUNCTION public.korus_convite_validar(TEXT) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_convite_validar(TEXT) TO korus_runtime;

COMMIT;
