BEGIN;

-- Serializa a publicação de uma nova versão com as transições da OS.
-- A S04-08 deve colocar a OS em AGUARDANDO_DECISAO antes de inserir vN+1.
CREATE FUNCTION public.korus_os_validar_publicacao_proposta() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
DECLARE
    situacao_atual public.ordem_servico_situacao;
BEGIN
    SELECT os.situacao INTO situacao_atual
    FROM public.ordens_servico AS os
    WHERE os.id = NEW.os_id
      AND os.empresa_id = NEW.empresa_id
      AND os.filial_id = NEW.filial_id
    FOR UPDATE;

    IF situacao_atual IS NULL THEN
        RAISE EXCEPTION 'ordem de serviço não encontrada' USING ERRCODE = '23503';
    END IF;

    IF situacao_atual NOT IN ('RECEBIDA', 'EM_DIAGNOSTICO', 'AGUARDANDO_DECISAO') THEN
        RAISE EXCEPTION 'publicação exige OS em recepção, diagnóstico ou decisão' USING ERRCODE = '23514';
    END IF;

    IF NEW.situacao NOT IN ('RASCUNHO', 'AGUARDANDO_DECISAO') THEN
        RAISE EXCEPTION 'proposta não pode nascer decidida ou substituída' USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_validar_publicacao_proposta() FROM PUBLIC, korus_runtime;
CREATE TRIGGER ordens_servico_propostas_publicacao
BEFORE INSERT ON public.ordens_servico_propostas
FOR EACH ROW EXECUTE FUNCTION public.korus_os_validar_publicacao_proposta();

-- Substitui somente a validação, preservando a migration histórica aplicada.
CREATE OR REPLACE FUNCTION public.korus_os_validar_transicao() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
DECLARE
    situacao_versao_vigente public.proposta_situacao;
BEGIN
    IF NEW.empresa_id <> OLD.empresa_id
        OR NEW.filial_id <> OLD.filial_id
        OR NEW.cpf <> OLD.cpf
        OR NEW.nome <> OLD.nome
        OR NEW.telefone <> OLD.telefone
        OR NEW.marca IS DISTINCT FROM OLD.marca
        OR NEW.modelo IS DISTINCT FROM OLD.modelo
        OR NEW.cor IS DISTINCT FROM OLD.cor
        OR NEW.defeito_relatado <> OLD.defeito_relatado
        OR NEW.chave_idempotencia <> OLD.chave_idempotencia
        OR NEW.hash_conteudo <> OLD.hash_conteudo
        OR NEW.aberta_por <> OLD.aberta_por
    THEN
        RAISE EXCEPTION 'ordens_servico: somente situacao e motivo de encerramento podem ser alterados' USING ERRCODE = '23514';
    END IF;

    IF NEW.situacao IS DISTINCT FROM OLD.situacao THEN
        IF NOT (
            (OLD.situacao = 'RECEBIDA' AND NEW.situacao IN ('EM_DIAGNOSTICO', 'AGUARDANDO_DECISAO'))
            OR (OLD.situacao = 'EM_DIAGNOSTICO' AND NEW.situacao = 'AGUARDANDO_DECISAO')
            OR (OLD.situacao = 'AGUARDANDO_DECISAO' AND NEW.situacao IN ('AUTORIZADA', 'RECUSADA_AGUARDANDO_RETIRADA'))
            OR (OLD.situacao = 'AUTORIZADA' AND NEW.situacao IN ('EM_EXECUCAO', 'EM_TERCEIRO', 'AGUARDANDO_DECISAO'))
            OR (OLD.situacao = 'EM_EXECUCAO' AND NEW.situacao IN ('EM_TERCEIRO', 'PRONTA_PARA_RETIRADA', 'AGUARDANDO_DECISAO'))
            OR (OLD.situacao = 'EM_TERCEIRO' AND NEW.situacao = 'EM_EXECUCAO')
            OR (OLD.situacao = 'PRONTA_PARA_RETIRADA' AND NEW.situacao = 'ENCERRADA')
            OR (OLD.situacao = 'RECUSADA_AGUARDANDO_RETIRADA' AND NEW.situacao = 'ENCERRADA')
        ) THEN
            RAISE EXCEPTION 'transição de situação da OS não permitida' USING ERRCODE = '23514';
        END IF;

        IF NEW.situacao IN ('AUTORIZADA', 'EM_EXECUCAO', 'EM_TERCEIRO', 'PRONTA_PARA_RETIRADA') THEN
            SELECT p.situacao INTO situacao_versao_vigente
            FROM public.ordens_servico_propostas AS p
            WHERE p.os_id = NEW.id
              AND p.empresa_id = NEW.empresa_id
              AND p.filial_id = NEW.filial_id
            ORDER BY p.numero_versao DESC
            LIMIT 1;

            IF NEW.situacao = 'AUTORIZADA'
                AND situacao_versao_vigente IS DISTINCT FROM 'AUTORIZADA'::public.proposta_situacao
            THEN
                RAISE EXCEPTION 'autorização exige versão vigente autorizada' USING ERRCODE = '23514';
            END IF;

            IF NEW.situacao IN ('EM_EXECUCAO', 'EM_TERCEIRO', 'PRONTA_PARA_RETIRADA')
                AND situacao_versao_vigente IS DISTINCT FROM 'AUTORIZADA'::public.proposta_situacao
            THEN
                RAISE EXCEPTION 'execução exige versão vigente autorizada' USING ERRCODE = '23514';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_validar_transicao() FROM PUBLIC, korus_runtime;

-- Sem atribuição técnica persistida nesta issue, o runtime não pode gravar
-- diagnóstico por um operacional, mesmo fora da rota HTTP.
DROP POLICY ordens_servico_propostas_insert ON public.ordens_servico_propostas;
CREATE POLICY ordens_servico_propostas_insert
ON public.ordens_servico_propostas FOR INSERT TO korus_runtime
WITH CHECK (
    empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
    AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
    AND publicada_por = (SELECT NULLIF(current_setting('app.current_usuario_id', true), '')::UUID)
    AND (SELECT current_setting('app.current_perfil', true)) = 'ADMINISTRADOR'
    AND taxa_diagnostico IS NULL
    AND taxa_diagnostico_autorizada_previamente IS NULL
    AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
    AND (SELECT public.korus_authorization_contexto_atual_valido())
);

COMMIT;
