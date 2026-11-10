BEGIN;

-- A S04-05 só oferece ao runtime a transição de publicação da proposta v1.
-- As demais transições dependem dos comandos auditados das issues S04-08/10/14.
DROP POLICY ordens_servico_update ON public.ordens_servico;
CREATE POLICY ordens_servico_update ON public.ordens_servico FOR UPDATE TO korus_runtime
    USING (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    )
    WITH CHECK (
        empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
        AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
        AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
        AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
        AND (SELECT public.korus_authorization_contexto_atual_valido())
    );

CREATE FUNCTION public.korus_os_limitar_transicao_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public AS $$
BEGIN
    IF current_user = 'korus_runtime' THEN
        IF NOT (
            OLD.situacao IN ('RECEBIDA', 'EM_DIAGNOSTICO')
            AND NEW.situacao = 'AGUARDANDO_DECISAO'
            AND NEW.motivo_encerramento IS NOT DISTINCT FROM OLD.motivo_encerramento
            AND EXISTS (
                SELECT 1
                FROM public.ordens_servico_propostas AS p
                WHERE p.os_id = OLD.id
                  AND p.empresa_id = OLD.empresa_id
                  AND p.filial_id = OLD.filial_id
                  AND p.situacao = 'AGUARDANDO_DECISAO'
            )
        ) THEN
            RAISE EXCEPTION 'transição exige comando autorizado e auditado'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_limitar_transicao_runtime() FROM PUBLIC, korus_runtime;
CREATE TRIGGER ordens_servico_runtime_transicao
BEFORE UPDATE ON public.ordens_servico
FOR EACH ROW EXECUTE FUNCTION public.korus_os_limitar_transicao_runtime();

-- O serviço grava recibo e auditoria depois do UPDATE, ainda na mesma transação.
-- A verificação diferida impede que o runtime confirme só a mudança de estado.
CREATE FUNCTION public.korus_os_exigir_publicacao_auditada() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
DECLARE
    xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
BEGIN
    IF session_user = 'korus_runtime'
        AND NEW.situacao IS DISTINCT FROM OLD.situacao
        AND NEW.situacao = 'AGUARDANDO_DECISAO'
    THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.eventos_auditoria AS a
            JOIN public.ordens_servico_propostas AS p
              ON p.id::TEXT = (a.depois #>> '{proposta,id}')
             AND p.os_id = NEW.id
             AND p.empresa_id = NEW.empresa_id
             AND p.filial_id = NEW.filial_id
             AND p.situacao = 'AGUARDANDO_DECISAO'
            WHERE a.xmin::TEXT = xid_atual
              AND a.empresa_id = NEW.empresa_id
              AND a.filial_id = NEW.filial_id
              AND a.entidade_id = NEW.id
              AND a.ator_usuario_id = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
              AND a.acao = 'PUBLICAR_PROPOSTA_OS'
              AND a.resultado = 'SUCESSO'
              AND a.depois ->> 'situacao' = 'AGUARDANDO_DECISAO'
        ) OR NOT EXISTS (
            SELECT 1 FROM public.ordens_servico_recibo_eventos AS r
            WHERE r.xmin::TEXT = xid_atual
              AND r.os_id = NEW.id
              AND r.empresa_id = NEW.empresa_id
              AND r.filial_id = NEW.filial_id
              AND r.gerado_por = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
              AND r.conteudo ->> 'situacao' = 'AGUARDANDO_DECISAO'
        ) THEN
            RAISE EXCEPTION 'publicação exige recibo e auditoria na mesma transação'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_exigir_publicacao_auditada() FROM PUBLIC, korus_runtime;
CREATE CONSTRAINT TRIGGER ordens_servico_runtime_publicacao_auditada
AFTER UPDATE ON public.ordens_servico
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.korus_os_exigir_publicacao_auditada();

-- O agregado é montado como RASCUNHO e publicado na mesma transação.
-- Apenas o status muda nessa publicação; nenhum conteúdo fica editável.
DROP POLICY ordens_servico_propostas_insert ON public.ordens_servico_propostas;
CREATE POLICY ordens_servico_propostas_insert
ON public.ordens_servico_propostas FOR INSERT TO korus_runtime
WITH CHECK (
    empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
    AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
    AND publicada_por = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
    AND situacao = 'RASCUNHO'
    AND taxa_diagnostico IS NULL
    AND taxa_diagnostico_autorizada_previamente IS NULL
    AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
    AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
    AND (SELECT public.korus_authorization_contexto_atual_valido())
);
GRANT UPDATE (situacao) ON public.ordens_servico_propostas TO korus_runtime;
CREATE POLICY ordens_servico_propostas_publicar_rascunho
ON public.ordens_servico_propostas FOR UPDATE TO korus_runtime
USING (
    empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
    AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
    AND publicada_por = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
    AND situacao = 'RASCUNHO'
    AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
    AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
    AND (SELECT public.korus_authorization_contexto_atual_valido())
)
WITH CHECK (
    empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
    AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
    AND publicada_por = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
    AND situacao = 'AGUARDANDO_DECISAO'
    AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
    AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
    AND (SELECT public.korus_authorization_contexto_atual_valido())
);

-- Uma proposta não pode ficar publicada sem a transição da OS na mesma
-- transação; o trigger diferido da OS exige o recibo e a auditoria correspondentes.
CREATE FUNCTION public.korus_os_exigir_proposta_publicada_com_os() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
BEGIN
    IF session_user = 'korus_runtime'
        AND OLD.situacao = 'RASCUNHO'
        AND NEW.situacao = 'AGUARDANDO_DECISAO'
        AND NOT EXISTS (
            SELECT 1 FROM public.ordens_servico AS os
            WHERE os.id = NEW.os_id
              AND os.empresa_id = NEW.empresa_id
              AND os.filial_id = NEW.filial_id
              AND os.situacao = 'AGUARDANDO_DECISAO'
              AND os.xmin::TEXT = (txid_current() % 4294967296)::TEXT
        )
    THEN
        RAISE EXCEPTION 'proposta publicada exige transição auditada da OS na mesma transação'
            USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_exigir_proposta_publicada_com_os() FROM PUBLIC, korus_runtime;
CREATE CONSTRAINT TRIGGER ordens_servico_proposta_publicada_com_os
AFTER UPDATE ON public.ordens_servico_propostas
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.korus_os_exigir_proposta_publicada_com_os();

DROP POLICY ordens_servico_proposta_itens_insert ON public.ordens_servico_proposta_itens;
CREATE POLICY ordens_servico_proposta_itens_insert
ON public.ordens_servico_proposta_itens FOR INSERT TO korus_runtime
WITH CHECK (
    empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
    AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
    AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
    AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
    AND (SELECT public.korus_authorization_contexto_atual_valido())
);

CREATE FUNCTION public.korus_os_validar_item_rascunho() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
DECLARE
    situacao_atual public.proposta_situacao;
BEGIN
    IF session_user = 'korus_runtime' THEN
        SELECT p.situacao INTO situacao_atual
        FROM public.ordens_servico_propostas AS p
        WHERE p.id = NEW.proposta_id
          AND p.os_id = NEW.os_id
          AND p.empresa_id = NEW.empresa_id
          AND p.filial_id = NEW.filial_id
        FOR UPDATE;

        IF situacao_atual IS DISTINCT FROM 'RASCUNHO'::public.proposta_situacao THEN
            RAISE EXCEPTION 'itens de proposta publicada são imutáveis'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_validar_item_rascunho() FROM PUBLIC, korus_runtime;
CREATE TRIGGER ordens_servico_proposta_itens_rascunho
BEFORE INSERT ON public.ordens_servico_proposta_itens
FOR EACH ROW EXECUTE FUNCTION public.korus_os_validar_item_rascunho();

COMMIT;
