BEGIN;

-- A leitura consolidada da OS aprovada na S04-06 inclui sua custódia externa.
-- Replica o escopo da custódia inicial: somente Administrador da mesma empresa
-- e filiais ativas no contexto consolidado READ_ONLY.
ALTER POLICY ordens_servico_custodia_terceiros_select
    ON public.ordens_servico_custodia_terceiros
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (
                filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
                AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
            )
            OR (
                (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
                AND (SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
                AND (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID) IS NULL
                AND EXISTS (
                    SELECT 1 FROM public.filiais AS f
                    WHERE f.id = ordens_servico_custodia_terceiros.filial_id
                      AND f.empresa_id = ordens_servico_custodia_terceiros.empresa_id
                      AND f.ativa
                )
            )
        )
    );

COMMIT;
