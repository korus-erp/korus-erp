BEGIN;

-- O estoque precisa reconhecer referências de OS mesmo com o módulo desligado.
-- A classificação é restrita ao escopo autorizado da transação.
CREATE OR REPLACE FUNCTION public.korus_estoque_operacao_vinculada_os(op_id UUID)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
    SELECT op_id IS NOT NULL
       AND (SELECT public.korus_authorization_contexto_atual_valido())
       AND EXISTS (
            SELECT 1
            FROM (
                SELECT empresa_id, filial_id FROM public.ordens_servico WHERE id = op_id
                UNION ALL
                SELECT empresa_id, filial_id FROM public.ordens_servico_propostas WHERE id = op_id
                UNION ALL
                SELECT empresa_id, filial_id FROM public.ordens_servico_pecas_utilizadas WHERE id = op_id
                UNION ALL
                SELECT empresa_id, filial_id FROM public.ordens_servico_pecas_estornos WHERE id = op_id
                UNION ALL
                SELECT empresa_id, filial_id FROM public.ordens_servico_pecas_conferencias WHERE id = op_id
            ) AS referencia
            JOIN public.filiais AS filial
              ON filial.id = referencia.filial_id AND filial.empresa_id = referencia.empresa_id
            WHERE referencia.empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
              AND filial.ativa
              AND (
                  (current_setting('app.current_access', true) = 'READ_WRITE'
                   AND filial.id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
                  OR (current_setting('app.current_access', true) = 'READ_ONLY'
                      AND current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
                      AND NULLIF(current_setting('app.current_filial_id', true), '') IS NULL)
              )
       );
$$;

-- A guarda diferida continua exigindo o uso ou a conferência do próprio
-- movimento. Cada referência é consultada no escopo do próprio movimento.
CREATE OR REPLACE FUNCTION public.korus_os_peca_guardar_entrada_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_estorno_id UUID;
BEGIN
    IF session_user <> 'korus_runtime' OR NEW.operacao_vinculada_id IS NULL THEN
        RETURN NULL;
    END IF;

    IF NEW.sentido = 'REDUCAO' THEN
        IF public.korus_estoque_operacao_vinculada_os(NEW.operacao_vinculada_id)
           AND NOT EXISTS (
               SELECT 1 FROM public.ordens_servico_pecas_utilizadas uso
               WHERE uso.movimento_estoque_id = NEW.id
                 AND uso.os_id = NEW.operacao_vinculada_id
                 AND uso.empresa_id = NEW.empresa_id
                 AND uso.filial_id = NEW.filial_id
           ) THEN
            RAISE EXCEPTION 'saida com referencia de OS sem registro de uso vinculado'
                USING ERRCODE = '23514';
        END IF;
        RETURN NULL;
    END IF;

    IF EXISTS (
        SELECT 1 FROM (
            SELECT empresa_id, filial_id FROM public.ordens_servico WHERE id = NEW.operacao_vinculada_id
            UNION ALL
            SELECT empresa_id, filial_id FROM public.ordens_servico_propostas WHERE id = NEW.operacao_vinculada_id
            UNION ALL
            SELECT empresa_id, filial_id FROM public.ordens_servico_pecas_utilizadas WHERE id = NEW.operacao_vinculada_id
            UNION ALL
            SELECT empresa_id, filial_id FROM public.ordens_servico_pecas_conferencias WHERE id = NEW.operacao_vinculada_id
        ) AS referencia
        WHERE referencia.empresa_id = NEW.empresa_id AND referencia.filial_id = NEW.filial_id
    ) THEN
        RAISE EXCEPTION 'entrada nao pode usar referencia de OS ou uso'
            USING ERRCODE = '23514';
    END IF;

    SELECT id INTO v_estorno_id FROM public.ordens_servico_pecas_estornos
      WHERE id = NEW.operacao_vinculada_id
        AND empresa_id = NEW.empresa_id
        AND filial_id = NEW.filial_id;
    IF v_estorno_id IS NULL THEN RETURN NULL; END IF;

    IF NEW.tipo <> 'ENTRADA'
       OR NEW.classificacao <> 'PROPRIO_LOJA'
       OR NOT EXISTS (
           SELECT 1 FROM public.ordens_servico_pecas_conferencias conferencia
           WHERE conferencia.estorno_id = v_estorno_id
             AND conferencia.empresa_id = NEW.empresa_id
             AND conferencia.filial_id = NEW.filial_id
             AND conferencia.movimento_entrada_id = NEW.id
             AND conferencia.condicao = 'APTA'
       ) THEN
        RAISE EXCEPTION 'entrada de estorno sem conferencia APTA vinculada'
            USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END $$;

COMMIT;
