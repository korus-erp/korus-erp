BEGIN;

DROP POLICY os_pecas_insert ON public.ordens_servico_pecas_utilizadas;

CREATE POLICY os_pecas_insert ON public.ordens_servico_pecas_utilizadas
    FOR INSERT TO korus_runtime
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        AND EXISTS (
            SELECT 1 FROM public.ordens_servico os
            WHERE os.id = ordens_servico_pecas_utilizadas.os_id
              AND os.empresa_id = ordens_servico_pecas_utilizadas.empresa_id
              AND os.filial_id = ordens_servico_pecas_utilizadas.filial_id
              AND os.situacao = 'EM_EXECUCAO'
              AND (
                  (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
                  OR os.tecnico_usuario_id = ordens_servico_pecas_utilizadas.ator_usuario_id
              )
        )
        AND EXISTS (
            SELECT 1 FROM public.ordens_servico_propostas p
            WHERE p.id = ordens_servico_pecas_utilizadas.proposta_id
              AND p.empresa_id = ordens_servico_pecas_utilizadas.empresa_id
              AND p.filial_id = ordens_servico_pecas_utilizadas.filial_id
              AND p.os_id = ordens_servico_pecas_utilizadas.os_id
              AND p.numero_versao = ordens_servico_pecas_utilizadas.numero_versao
              AND p.situacao = 'AUTORIZADA'
        )
    );

COMMIT;
