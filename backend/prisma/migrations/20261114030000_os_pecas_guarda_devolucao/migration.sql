BEGIN;

CREATE INDEX os_pecas_conferencias_uso_idx ON public.ordens_servico_pecas_conferencias
    (empresa_id, filial_id, uso_id, ocorrido_em, id);

CREATE FUNCTION public.korus_estoque_operacao_vinculada_os(op_id UUID) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
    SELECT op_id IS NOT NULL AND (
        EXISTS (SELECT 1 FROM public.ordens_servico WHERE id = op_id)
        OR EXISTS (SELECT 1 FROM public.ordens_servico_propostas WHERE id = op_id)
        OR EXISTS (SELECT 1 FROM public.ordens_servico_pecas_utilizadas WHERE id = op_id)
        OR EXISTS (SELECT 1 FROM public.ordens_servico_pecas_estornos WHERE id = op_id)
        OR EXISTS (SELECT 1 FROM public.ordens_servico_pecas_conferencias WHERE id = op_id)
    );
$$;
REVOKE ALL ON FUNCTION public.korus_estoque_operacao_vinculada_os(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_estoque_operacao_vinculada_os(UUID) TO korus_runtime;

-- Uma unidade volta a ficar disponível apenas se cada consumo dessa identidade
-- tiver uma conferência APTA. A checagem diferida permite que o motor de estoque
-- posicione a unidade antes da inserção da conferência na mesma transação.
CREATE FUNCTION public.korus_os_peca_guardar_unidade_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    v_classificacao public.estoque_classificacao;
BEGIN
    IF session_user <> 'korus_runtime' THEN
        RETURN NULL;
    END IF;
    SELECT classificacao_atual INTO v_classificacao
      FROM public.unidades_fisicas WHERE id = NEW.id;
    IF v_classificacao IS NULL THEN
        RETURN NULL;
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.ordens_servico_pecas_utilizadas uso
        WHERE uso.empresa_id = NEW.empresa_id
          AND uso.filial_id = NEW.filial_id
          AND uso.produto_id = NEW.produto_id
          AND NEW.id = ANY(uso.unidades_ids)
          AND NOT EXISTS (
              SELECT 1 FROM public.ordens_servico_pecas_conferencias conferencia
              WHERE conferencia.empresa_id = uso.empresa_id
                AND conferencia.filial_id = uso.filial_id
                AND conferencia.uso_id = uso.id
                AND conferencia.condicao = 'APTA'
                AND NEW.id = ANY(conferencia.unidades_ids)
          )
    ) THEN
        RAISE EXCEPTION 'unidade de OS sem conferencia APTA'
            USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_peca_guardar_unidade_runtime() FROM PUBLIC, korus_runtime;
CREATE CONSTRAINT TRIGGER os_pecas_guardar_unidade
    AFTER UPDATE ON public.unidades_fisicas
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    EXECUTE FUNCTION public.korus_os_peca_guardar_unidade_runtime();

-- A referência a uma OS/uso nunca autoriza uma entrada. A referência a estorno
-- exige conferência APTA com este movimento, validada também pelo trigger D13.
CREATE FUNCTION public.korus_os_peca_guardar_entrada_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    v_estorno public.ordens_servico_pecas_estornos%ROWTYPE;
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

    IF EXISTS (SELECT 1 FROM public.ordens_servico
               WHERE id = NEW.operacao_vinculada_id)
       OR EXISTS (SELECT 1 FROM public.ordens_servico_propostas
                  WHERE id = NEW.operacao_vinculada_id)
       OR EXISTS (SELECT 1 FROM public.ordens_servico_pecas_utilizadas
                  WHERE id = NEW.operacao_vinculada_id)
       OR EXISTS (SELECT 1 FROM public.ordens_servico_pecas_conferencias
                  WHERE id = NEW.operacao_vinculada_id) THEN
        RAISE EXCEPTION 'entrada nao pode usar referencia de OS ou uso'
            USING ERRCODE = '23514';
    END IF;

    SELECT * INTO v_estorno FROM public.ordens_servico_pecas_estornos
      WHERE id = NEW.operacao_vinculada_id;
    IF v_estorno.id IS NULL THEN RETURN NULL; END IF;
    IF v_estorno.empresa_id <> NEW.empresa_id
       OR v_estorno.filial_id <> NEW.filial_id
       OR NEW.tipo <> 'ENTRADA'
       OR NEW.classificacao <> 'PROPRIO_LOJA'
       OR NOT EXISTS (
           SELECT 1 FROM public.ordens_servico_pecas_conferencias conferencia
           WHERE conferencia.estorno_id = v_estorno.id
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
REVOKE ALL ON FUNCTION public.korus_os_peca_guardar_entrada_runtime() FROM PUBLIC, korus_runtime;
CREATE CONSTRAINT TRIGGER os_pecas_guardar_entrada
    AFTER INSERT ON public.movimentos_estoque
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
    EXECUTE FUNCTION public.korus_os_peca_guardar_entrada_runtime();

COMMIT;
