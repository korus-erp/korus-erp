BEGIN;

-- Mesmo limite da projeção de Locais: somente o nome do autor de um
-- movimento da empresa e filial autorizadas, sem SELECT geral em usuários.
CREATE FUNCTION public.korus_estoque_movimento_responsavel(p_movimento UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT u.nome
    FROM public.movimentos_estoque AS m
    JOIN public.usuarios AS u
      ON u.id = m.ator_usuario_id AND u.empresa_id = m.empresa_id
    WHERE m.id = p_movimento
      AND m.empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
      AND m.filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
      AND current_setting('app.current_access', true) = 'READ_WRITE'
      AND current_setting('app.current_perfil', true) IN ('ADMINISTRADOR', 'OPERACIONAL')
      AND public.korus_authorization_contexto_atual_valido()
$$;

REVOKE ALL ON FUNCTION public.korus_estoque_movimento_responsavel(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_estoque_movimento_responsavel(UUID) TO korus_runtime;

COMMIT;
