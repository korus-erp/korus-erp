BEGIN;

-- A política restritiva original também protegia INSERT por meio de USING.
-- Explicitar WITH CHECK antes de admitir o contexto de consulta.
DO $$
DECLARE tabela TEXT;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['orcamentos','edicoes_orcamento','itens_orcamento',
                                'versoes_orcamento','itens_versao_orcamento'] LOOP
    EXECUTE format($policy$
      ALTER POLICY escopo ON public.%1$I USING (
        empresa_id = (SELECT nullif(current_setting('app.current_empresa_id',true),'')::uuid)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
          (filial_id = (SELECT nullif(current_setting('app.current_filial_id',true),'')::uuid)
           AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
           AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL'))
          OR (
            (SELECT current_setting('app.current_perfil',true)) = 'ADMINISTRADOR'
            AND (SELECT current_setting('app.current_access',true)) = 'READ_ONLY'
            AND (SELECT nullif(current_setting('app.current_filial_id',true),'') IS NULL)
            AND EXISTS (SELECT 1 FROM public.filiais f
              WHERE f.id = %1$I.filial_id AND f.empresa_id = %1$I.empresa_id AND f.ativa)
          )
        )
      ) WITH CHECK (
        empresa_id = (SELECT nullif(current_setting('app.current_empresa_id',true),'')::uuid)
        AND filial_id = (SELECT nullif(current_setting('app.current_filial_id',true),'')::uuid)
        AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
        AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
      )$policy$, tabela);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.korus_orcamentos_vendedores(ids UUID[])
RETURNS TABLE (id UUID, nome TEXT) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
  SELECT u.id, u.nome::text FROM public.usuarios u
  WHERE u.id = ANY(ids)
    AND public.korus_authorization_contexto_atual_valido()
    AND u.empresa_id = nullif(current_setting('app.current_empresa_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.orcamentos o
      JOIN public.filiais f ON f.id = o.filial_id AND f.empresa_id = o.empresa_id AND f.ativa
      WHERE o.empresa_id = u.empresa_id AND o.vendedor_id = u.id
        AND ((current_setting('app.current_access',true) = 'READ_WRITE'
              AND o.filial_id = nullif(current_setting('app.current_filial_id',true),'')::uuid)
          OR (current_setting('app.current_access',true) = 'READ_ONLY'
              AND current_setting('app.current_perfil',true) = 'ADMINISTRADOR'
              AND nullif(current_setting('app.current_filial_id',true),'') IS NULL))
    )
$$;
COMMIT;
