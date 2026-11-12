BEGIN;

-- Amplia somente SELECT para Administrador consolidado em filiais ativas.
-- A autorização atual é revalidada por comando e a policy de filiais aplica RLS.
ALTER POLICY ordens_servico_select ON public.ordens_servico
    USING (
        ordens_servico.empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (
                ordens_servico.filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
                AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
            )
            OR (
                (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
                AND (SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
                AND (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID) IS NULL
                AND EXISTS (
                    SELECT 1 FROM public.filiais AS f
                    WHERE f.id = ordens_servico.filial_id
                      AND f.empresa_id = ordens_servico.empresa_id
                      AND f.ativa
                )
            )
        )
    );

ALTER POLICY ordens_servico_identificadores_select ON public.ordens_servico_identificadores
    USING (
        ordens_servico_identificadores.empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (
                ordens_servico_identificadores.filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
                AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
            )
            OR (
                (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
                AND (SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
                AND (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID) IS NULL
                AND EXISTS (
                    SELECT 1 FROM public.filiais AS f
                    WHERE f.id = ordens_servico_identificadores.filial_id
                      AND f.empresa_id = ordens_servico_identificadores.empresa_id
                      AND f.ativa
                )
            )
        )
    );

ALTER POLICY ordens_servico_checklist_itens_select ON public.ordens_servico_checklist_itens
    USING (
        ordens_servico_checklist_itens.empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (
                ordens_servico_checklist_itens.filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
                AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
            )
            OR (
                (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
                AND (SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
                AND (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID) IS NULL
                AND EXISTS (
                    SELECT 1 FROM public.filiais AS f
                    WHERE f.id = ordens_servico_checklist_itens.filial_id
                      AND f.empresa_id = ordens_servico_checklist_itens.empresa_id
                      AND f.ativa
                )
            )
        )
    );

ALTER POLICY ordens_servico_custodia_eventos_select ON public.ordens_servico_custodia_eventos
    USING (
        ordens_servico_custodia_eventos.empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (
                ordens_servico_custodia_eventos.filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
                AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
            )
            OR (
                (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
                AND (SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
                AND (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID) IS NULL
                AND EXISTS (
                    SELECT 1 FROM public.filiais AS f
                    WHERE f.id = ordens_servico_custodia_eventos.filial_id
                      AND f.empresa_id = ordens_servico_custodia_eventos.empresa_id
                      AND f.ativa
                )
            )
        )
    );

ALTER POLICY ordens_servico_propostas_select ON public.ordens_servico_propostas
    USING (
        ordens_servico_propostas.empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (
                ordens_servico_propostas.filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
                AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
            )
            OR (
                (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
                AND (SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
                AND (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID) IS NULL
                AND EXISTS (
                    SELECT 1 FROM public.filiais AS f
                    WHERE f.id = ordens_servico_propostas.filial_id
                      AND f.empresa_id = ordens_servico_propostas.empresa_id
                      AND f.ativa
                )
            )
        )
    );

ALTER POLICY ordens_servico_proposta_itens_select ON public.ordens_servico_proposta_itens
    USING (
        ordens_servico_proposta_itens.empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (
                ordens_servico_proposta_itens.filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
                AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
            )
            OR (
                (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
                AND (SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
                AND (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID) IS NULL
                AND EXISTS (
                    SELECT 1 FROM public.filiais AS f
                    WHERE f.id = ordens_servico_proposta_itens.filial_id
                      AND f.empresa_id = ordens_servico_proposta_itens.empresa_id
                      AND f.ativa
                )
            )
        )
    );

ALTER POLICY ordens_servico_recibo_eventos_select ON public.ordens_servico_recibo_eventos
    USING (
        ordens_servico_recibo_eventos.empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND (
            (
                ordens_servico_recibo_eventos.filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
                AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
            )
            OR (
                (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
                AND (SELECT current_setting('app.current_access', true)) = 'READ_ONLY'
                AND (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID) IS NULL
                AND EXISTS (
                    SELECT 1 FROM public.filiais AS f
                    WHERE f.id = ordens_servico_recibo_eventos.filial_id
                      AND f.empresa_id = ordens_servico_recibo_eventos.empresa_id
                      AND f.ativa
                )
            )
        )
    );

COMMIT;
