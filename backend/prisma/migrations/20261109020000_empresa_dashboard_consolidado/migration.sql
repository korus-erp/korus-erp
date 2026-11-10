BEGIN;

-- Leitura consolidada apenas para o administrador da própria empresa e filiais ativas.
-- Políticas de INSERT/UPDATE permanecem restritas à filial selecionada.
DROP POLICY produtos_select ON public.produtos;
CREATE POLICY produtos_select ON public.produtos FOR SELECT TO korus_runtime USING (
  empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::uuid)
  AND (SELECT public.korus_authorization_contexto_atual_valido())
  AND (
    (filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::uuid)
      AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE'))
    OR
    ((SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
      AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
      AND (SELECT NULLIF(current_setting('app.current_filial_id', true), '')) IS NULL
      AND EXISTS (SELECT 1 FROM public.filiais f
        WHERE f.id = filial_id AND f.empresa_id = empresa_id AND f.ativa))
  )
);

DROP POLICY saldos_estoque_select ON public.saldos_estoque;
CREATE POLICY saldos_estoque_select ON public.saldos_estoque FOR SELECT TO korus_runtime USING (
  empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::uuid)
  AND (SELECT public.korus_authorization_contexto_atual_valido())
  AND (
    (filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::uuid)
      AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE'))
    OR
    ((SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
      AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
      AND (SELECT NULLIF(current_setting('app.current_filial_id', true), '')) IS NULL
      AND EXISTS (SELECT 1 FROM public.filiais f
        WHERE f.id = filial_id AND f.empresa_id = empresa_id AND f.ativa))
  )
);

DROP POLICY movimentos_estoque_select ON public.movimentos_estoque;
CREATE POLICY movimentos_estoque_select ON public.movimentos_estoque FOR SELECT TO korus_runtime USING (
  empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::uuid)
  AND (SELECT public.korus_authorization_contexto_atual_valido())
  AND (
    (filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::uuid)
      AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE'))
    OR
    ((SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
      AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
      AND (SELECT NULLIF(current_setting('app.current_filial_id', true), '')) IS NULL
      AND EXISTS (SELECT 1 FROM public.filiais f
        WHERE f.id = filial_id AND f.empresa_id = empresa_id AND f.ativa))
  )
);

COMMIT;
