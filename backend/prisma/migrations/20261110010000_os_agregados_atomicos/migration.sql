BEGIN;

-- Estabiliza o preflight, inclusive a auditoria sem FK para OS, enquanto os
-- triggers são instalados. Deploy deve usar janela sem escritas concorrentes.
LOCK TABLE public.ordens_servico, public.ordens_servico_identificadores,
    public.ordens_servico_checklist_itens, public.ordens_servico_custodia_eventos,
    public.ordens_servico_propostas, public.ordens_servico_proposta_itens,
    public.ordens_servico_recibo_eventos, public.eventos_auditoria
    IN SHARE ROW EXCLUSIVE MODE;

CREATE INDEX eventos_auditoria_os_entidade_idx ON public.eventos_auditoria (entidade_id)
    WHERE entidade = 'ORDEM_SERVICO';

-- Fronteira S04-05: somente recepção e publicação v1. Não concede comandos
-- das S04-08/10/14. Contexto é confiável, derivado da sessão pelo backend.
-- Helpers privados não são endpoints SECURITY DEFINER invocáveis pelo runtime.
CREATE FUNCTION public.korus_os_cpf_valido(cpf TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
DECLARE soma INTEGER; digito INTEGER; tamanho INTEGER; i INTEGER;
BEGIN
    IF cpf !~ '^[0-9]{11}$' OR cpf = repeat(left(cpf, 1), 11) THEN RETURN false; END IF;
    FOR tamanho IN 9..10 LOOP
        soma := 0;
        FOR i IN 1..tamanho LOOP
            soma := soma + substr(cpf, i, 1)::INTEGER * (tamanho + 2 - i);
        END LOOP;
        digito := CASE WHEN soma % 11 < 2 THEN 0 ELSE 11 - soma % 11 END;
        IF substr(cpf, tamanho + 1, 1)::INTEGER <> digito THEN RETURN false; END IF;
    END LOOP;
    RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_cpf_valido(TEXT) FROM PUBLIC, korus_runtime;

-- O snapshot de entrada tem versão de estrutura, distinta de um padrão
-- funcional aprovado. Não atribui versão a um catálogo ainda não definido.
ALTER TABLE public.ordens_servico
    ADD COLUMN checklist_estrutura_versao INTEGER NOT NULL DEFAULT 1
        CHECK (checklist_estrutura_versao = 1);

CREATE FUNCTION public.korus_os_conteudo_recibo(os_uuid UUID, versao INTEGER) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
    SELECT jsonb_build_object(
        'situacao', CASE WHEN versao = 1 THEN 'RECEBIDA' ELSE 'AGUARDANDO_DECISAO' END,
        'cliente', jsonb_build_object('cpf', os.cpf, 'nome', os.nome, 'telefone', os.telefone),
        'aparelho', jsonb_build_object('marca', os.marca, 'modelo', os.modelo, 'cor', os.cor,
            'identificadores', COALESCE((SELECT jsonb_agg(jsonb_build_object('tipo', i.tipo, 'valor', i.valor)
                ORDER BY i.tipo, i.valor) FROM public.ordens_servico_identificadores i WHERE i.os_id = os.id), '[]'::JSONB)),
        'defeitoRelatado', os.defeito_relatado,
        'checklist', COALESCE((SELECT jsonb_agg(jsonb_build_object('item', c.item, 'condicao', c.condicao,
            'observacao', c.observacao) ORDER BY c.sequencia)
            FROM public.ordens_servico_checklist_itens c WHERE c.os_id = os.id), '[]'::JSONB)
    ) || CASE WHEN versao = 2 THEN (SELECT jsonb_build_object('proposta', jsonb_build_object(
        'numeroVersao', p.numero_versao, 'tipo', p.tipo, 'diagnostico', p.diagnostico,
        'taxaDiagnostico', NULL, 'valorTotal', p.valor_total::TEXT,
        'condicoes', p.condicoes, 'condicoesGarantia', p.condicoes_garantia,
        'itens', COALESCE((SELECT jsonb_agg(jsonb_build_object('descricao', i.descricao,
            'quantidade', i.quantidade, 'valorUnitario', i.valor_unitario::TEXT) ORDER BY i.sequencia)
            FROM public.ordens_servico_proposta_itens i WHERE i.proposta_id = p.id), '[]'::JSONB)))
        FROM public.ordens_servico_propostas p WHERE p.os_id = os.id AND p.numero_versao = 1)
    ELSE '{}'::JSONB END
    FROM public.ordens_servico os WHERE os.id = os_uuid;
$$;
REVOKE ALL ON FUNCTION public.korus_os_conteudo_recibo(UUID, INTEGER) FROM PUBLIC, korus_runtime;

CREATE FUNCTION public.korus_os_conteudo_auditoria(os_uuid UUID, versao INTEGER) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
    SELECT CASE WHEN versao = 1 THEN jsonb_build_object(
        'situacao', 'RECEBIDA', 'custodia', jsonb_build_object('tipo', 'RECEBIMENTO_FILIAL'),
        'recibo', jsonb_build_object('versao', 1),
        'checklist', jsonb_build_object('quantidadeItens', (SELECT count(*) FROM public.ordens_servico_checklist_itens WHERE os_id = os_uuid)),
        'aparelho', jsonb_build_object('quantidadeIdentificadores', (SELECT count(*) FROM public.ordens_servico_identificadores WHERE os_id = os_uuid)))
    ELSE (SELECT jsonb_build_object('situacao', 'AGUARDANDO_DECISAO', 'proposta', jsonb_build_object(
        'id', p.id, 'numeroVersao', 1, 'tipo', p.tipo, 'valorTotal', p.valor_total::TEXT,
        'quantidadeItens', (SELECT count(*) FROM public.ordens_servico_proposta_itens WHERE proposta_id = p.id)))
        FROM public.ordens_servico_propostas p WHERE p.os_id = os_uuid AND p.numero_versao = 1) END;
$$;
REVOKE ALL ON FUNCTION public.korus_os_conteudo_auditoria(UUID, INTEGER) FROM PUBLIC, korus_runtime;

-- Validador também usado pelo preflight: não modifica dados nem devolve PII.
CREATE FUNCTION public.korus_os_conferir_agregado(os_uuid UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    os public.ordens_servico%ROWTYPE;
    p public.ordens_servico_propostas%ROWTYPE;
    r public.ordens_servico_recibo_eventos%ROWTYPE;
    quantidade_registros INTEGER; total NUMERIC; esperado JSONB; conteudo JSONB;
BEGIN
    SELECT * INTO STRICT os FROM public.ordens_servico WHERE id = os_uuid;
    IF NOT public.korus_os_cpf_valido(os.cpf::TEXT)
       OR os.situacao NOT IN ('RECEBIDA', 'EM_DIAGNOSTICO', 'AGUARDANDO_DECISAO')
       OR (os.marca IS NULL AND os.modelo IS NULL AND NOT EXISTS (
           SELECT 1 FROM public.ordens_servico_identificadores WHERE os_id = os.id)) THEN
        RAISE EXCEPTION 'OS: cadastro ou estado incompatível com S04-05' USING ERRCODE = '23514';
    END IF;
    SELECT count(*) INTO quantidade_registros FROM public.ordens_servico_checklist_itens WHERE os_id = os.id;
    IF quantidade_registros NOT BETWEEN 1 AND 50 OR EXISTS (
        SELECT 1 FROM public.ordens_servico_checklist_itens WHERE os_id = os.id AND sequencia > quantidade_registros)
       OR (SELECT count(*) FROM public.ordens_servico_identificadores WHERE os_id = os.id) > 5 THEN
        RAISE EXCEPTION 'OS: checklist ou identificadores incompletos' USING ERRCODE = '23514';
    END IF;
    IF (SELECT count(*) FROM public.ordens_servico_custodia_eventos WHERE os_id = os.id) <> 1
       OR NOT EXISTS (SELECT 1 FROM public.ordens_servico_custodia_eventos
           WHERE os_id = os.id AND tipo = 'RECEBIMENTO_FILIAL' AND responsavel_usuario_id = os.aberta_por) THEN
        RAISE EXCEPTION 'OS: custódia inicial obrigatória e única' USING ERRCODE = '23514';
    END IF;
    SELECT count(*) INTO quantidade_registros FROM public.ordens_servico_propostas WHERE os_id = os.id;
    IF quantidade_registros > 1 OR (os.situacao = 'AGUARDANDO_DECISAO') <> (quantidade_registros = 1) THEN
        RAISE EXCEPTION 'OS: proposta incompatível com estado' USING ERRCODE = '23514';
    END IF;
    IF quantidade_registros = 1 THEN
        SELECT * INTO STRICT p FROM public.ordens_servico_propostas WHERE os_id = os.id;
        IF p.numero_versao <> 1 OR p.situacao <> 'AGUARDANDO_DECISAO'
           OR p.taxa_diagnostico IS NOT NULL OR p.taxa_diagnostico_autorizada_previamente IS NOT NULL THEN
            RAISE EXCEPTION 'OS: publicação v1 incompleta ou não suportada' USING ERRCODE = '23514';
        END IF;
        SELECT count(*), COALESCE(sum(i.quantidade::NUMERIC * i.valor_unitario), 0)
            INTO quantidade_registros, total FROM public.ordens_servico_proposta_itens i WHERE i.proposta_id = p.id;
        IF (p.tipo = 'ORCAMENTO' AND (quantidade_registros NOT BETWEEN 1 AND 100 OR total <> p.valor_total))
           OR (p.tipo = 'PRECO_ACORDADO' AND quantidade_registros <> 0)
           OR EXISTS (SELECT 1 FROM public.ordens_servico_proposta_itens WHERE proposta_id = p.id AND sequencia > quantidade_registros) THEN
            RAISE EXCEPTION 'OS: itens ou total da proposta inconsistentes' USING ERRCODE = '23514';
        END IF;
    END IF;
    quantidade_registros := CASE WHEN p.id IS NULL THEN 1 ELSE 2 END;
    IF (SELECT count(*) FROM public.ordens_servico_recibo_eventos WHERE os_id = os.id) <> quantidade_registros
       OR (SELECT count(*) FROM public.eventos_auditoria WHERE entidade = 'ORDEM_SERVICO' AND entidade_id = os.id) <> quantidade_registros THEN
        RAISE EXCEPTION 'OS: recibo e auditoria obrigatórios por comando' USING ERRCODE = '23514';
    END IF;
    FOR r IN SELECT * FROM public.ordens_servico_recibo_eventos WHERE os_id = os.id LOOP
        IF r.versao NOT BETWEEN 1 AND quantidade_registros OR r.gerado_por <> (CASE WHEN r.versao = 1 THEN os.aberta_por ELSE p.publicada_por END) THEN
            RAISE EXCEPTION 'OS: versão ou ator do recibo inconsistente' USING ERRCODE = '23514';
        END IF;
        -- Ordem de identificadores não tem significado de domínio.
        conteudo := jsonb_set(r.conteudo - 'custodiaAbertaEm', '{aparelho,identificadores}',
            COALESCE((SELECT jsonb_agg(e ORDER BY e->>'tipo', e->>'valor')
                FROM jsonb_array_elements(r.conteudo #> '{aparelho,identificadores}') e), '[]'::JSONB));
        BEGIN
            PERFORM (r.conteudo->>'custodiaAbertaEm')::TIMESTAMPTZ;
        EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
            RAISE EXCEPTION 'OS: data do recibo inválida' USING ERRCODE = '23514';
        END;
        esperado := public.korus_os_conteudo_recibo(os.id, r.versao);
        IF conteudo IS DISTINCT FROM esperado OR jsonb_typeof(r.conteudo->'custodiaAbertaEm') IS DISTINCT FROM 'string' THEN
            RAISE EXCEPTION 'OS: conteúdo do recibo inconsistente' USING ERRCODE = '23514';
        END IF;
        IF NOT EXISTS (SELECT 1 FROM public.eventos_auditoria a
            WHERE a.entidade = 'ORDEM_SERVICO' AND a.entidade_id = os.id
              AND a.empresa_id = os.empresa_id AND a.filial_id = os.filial_id
              AND a.ator_tipo = 'USUARIO' AND a.ator_usuario_id = r.gerado_por
              AND a.ator_identificador_tecnico IS NULL AND a.escopo = 'OPERACIONAL' AND a.resultado = 'SUCESSO'
              AND a.acao = CASE WHEN r.versao = 1 THEN 'ABRIR_OS_RECEPCAO' ELSE 'PUBLICAR_PROPOSTA_OS' END
              AND a.antes = CASE WHEN r.versao = 1 THEN '{}'::JSONB ELSE jsonb_build_object('situacao', a.antes->>'situacao') END
              AND (r.versao = 1 OR a.antes->>'situacao' IN ('RECEBIDA', 'EM_DIAGNOSTICO'))
              AND a.depois = public.korus_os_conteudo_auditoria(os.id, r.versao)) THEN
            RAISE EXCEPTION 'OS: conteúdo da auditoria inconsistente' USING ERRCODE = '23514';
        END IF;
    END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_conferir_agregado(UUID) FROM PUBLIC, korus_runtime;

-- Falha fechada antes de instalar controles sobre uma base vulnerável.
-- IDs e categoria apenas; não corrige, remove ou replica dados pessoais.
DO $$
DECLARE os_id UUID;
BEGIN
    IF EXISTS (SELECT 1 FROM public.eventos_auditoria a
        WHERE (a.entidade = 'ORDEM_SERVICO' OR a.acao IN ('ABRIR_OS_RECEPCAO', 'PUBLICAR_PROPOSTA_OS'))
          AND (a.entidade <> 'ORDEM_SERVICO' OR NOT EXISTS (SELECT 1 FROM public.ordens_servico o WHERE o.id = a.entidade_id))) THEN
        RAISE EXCEPTION 'Preflight OS bloqueado: auditoria órfã ou entidade incorreta';
    END IF;
    FOR os_id IN SELECT id FROM public.ordens_servico LOOP
        BEGIN
            PERFORM public.korus_os_conferir_agregado(os_id);
        EXCEPTION WHEN OTHERS THEN
            RAISE EXCEPTION 'Preflight OS bloqueado: id %, motivo %', os_id, SQLERRM;
        END;
    END LOOP;
END $$;

REVOKE UPDATE ON public.ordens_servico FROM korus_runtime;
GRANT UPDATE (situacao, atualizada_em) ON public.ordens_servico TO korus_runtime;

CREATE FUNCTION public.korus_os_limitar_insert_runtime() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE os public.ordens_servico%ROWTYPE; xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
BEGIN
    IF session_user <> 'korus_runtime' THEN RETURN NEW; END IF;
    IF TG_TABLE_NAME = 'ordens_servico' THEN
        IF NEW.situacao <> 'RECEBIDA' OR NEW.motivo_encerramento IS NOT NULL THEN
            RAISE EXCEPTION 'OS deve nascer RECEBIDA' USING ERRCODE = '23514';
        END IF;
    ELSE
        -- Mesmo lock de ordem do serviço: OS antes de proposta/itens.
        SELECT * INTO os FROM public.ordens_servico WHERE id = NEW.os_id FOR UPDATE;
        IF TG_TABLE_NAME IN ('ordens_servico_identificadores', 'ordens_servico_checklist_itens', 'ordens_servico_custodia_eventos') THEN
            IF os.situacao <> 'RECEBIDA' OR NOT EXISTS (
                SELECT 1 FROM public.ordens_servico WHERE id = NEW.os_id AND xmin::TEXT = xid_atual) THEN
                RAISE EXCEPTION 'entrada imutável após recepção' USING ERRCODE = '23514';
            END IF;
            IF TG_TABLE_NAME = 'ordens_servico_custodia_eventos' THEN
                IF NEW.tipo <> 'RECEBIMENTO_FILIAL' OR NEW.observacao IS NOT NULL THEN
                    RAISE EXCEPTION 'custódia exige comando ainda indisponível' USING ERRCODE = '23514';
                END IF;
            END IF;
        ELSIF TG_TABLE_NAME = 'ordens_servico_propostas' THEN
            IF NEW.numero_versao <> 1 OR os.situacao NOT IN ('RECEBIDA', 'EM_DIAGNOSTICO') THEN
                RAISE EXCEPTION 'somente publicação v1 disponível' USING ERRCODE = '23514';
            END IF;
        ELSIF TG_TABLE_NAME = 'ordens_servico_recibo_eventos' THEN
            IF NOT EXISTS (SELECT 1 FROM public.ordens_servico WHERE id = NEW.os_id AND xmin::TEXT = xid_atual)
               OR NOT ((NEW.versao = 1 AND os.situacao = 'RECEBIDA') OR (NEW.versao = 2 AND os.situacao = 'AGUARDANDO_DECISAO')) THEN
                RAISE EXCEPTION 'recibo exige mutação correspondente na mesma transação' USING ERRCODE = '23514';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_limitar_insert_runtime() FROM PUBLIC, korus_runtime;

CREATE FUNCTION public.korus_os_conferir_commit_runtime() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE os_uuid UUID; xid_atual TEXT := (txid_current() % 4294967296)::TEXT; versao_auditoria INTEGER;
BEGIN
    IF session_user <> 'korus_runtime' THEN RETURN NULL; END IF;
    IF TG_TABLE_NAME = 'eventos_auditoria' THEN
        IF NEW.entidade <> 'ORDEM_SERVICO' AND NEW.acao NOT IN ('ABRIR_OS_RECEPCAO', 'PUBLICAR_PROPOSTA_OS') THEN RETURN NULL; END IF;
        os_uuid := NEW.entidade_id;
        IF NEW.entidade <> 'ORDEM_SERVICO' OR NEW.acao NOT IN ('ABRIR_OS_RECEPCAO', 'PUBLICAR_PROPOSTA_OS') THEN
            RAISE EXCEPTION 'evento OS não suportado' USING ERRCODE = '23514';
        END IF;
        versao_auditoria := CASE WHEN NEW.acao = 'ABRIR_OS_RECEPCAO' THEN 1 ELSE 2 END;
        IF NOT EXISTS (SELECT 1 FROM public.ordens_servico_recibo_eventos
            WHERE os_id = os_uuid AND ordens_servico_recibo_eventos.versao = versao_auditoria AND xmin::TEXT = xid_atual) THEN
            RAISE EXCEPTION 'auditoria OS exige recibo na mesma transação' USING ERRCODE = '23514';
        END IF;
    ELSE
        IF TG_TABLE_NAME = 'ordens_servico' THEN os_uuid := NEW.id; ELSE os_uuid := NEW.os_id; END IF;
    END IF;
    PERFORM public.korus_os_conferir_agregado(os_uuid);
    IF TG_TABLE_NAME = 'ordens_servico' AND TG_OP = 'UPDATE' THEN
        IF NOT EXISTS (SELECT 1 FROM public.eventos_auditoria a
            WHERE a.entidade = 'ORDEM_SERVICO' AND a.entidade_id = os_uuid
              AND a.acao = 'PUBLICAR_PROPOSTA_OS' AND a.xmin::TEXT = xid_atual
              AND a.antes = jsonb_build_object('situacao', OLD.situacao)) THEN
            RAISE EXCEPTION 'estado anterior da auditoria difere da transição' USING ERRCODE = '23514';
        END IF;
    END IF;
    IF TG_TABLE_NAME = 'ordens_servico_recibo_eventos' THEN
        IF NOT EXISTS (SELECT 1 FROM public.eventos_auditoria a
            WHERE a.entidade = 'ORDEM_SERVICO' AND a.entidade_id = os_uuid AND a.xmin::TEXT = xid_atual
              AND a.acao = CASE WHEN NEW.versao = 1 THEN 'ABRIR_OS_RECEPCAO' ELSE 'PUBLICAR_PROPOSTA_OS' END) THEN
            RAISE EXCEPTION 'recibo OS exige auditoria na mesma transação' USING ERRCODE = '23514';
        END IF;
        IF (NEW.conteudo->>'custodiaAbertaEm')::TIMESTAMPTZ IS DISTINCT FROM
            (SELECT ocorrido_em FROM public.ordens_servico_custodia_eventos WHERE os_id = os_uuid AND tipo = 'RECEBIMENTO_FILIAL') THEN
            RAISE EXCEPTION 'data de custódia do recibo inconsistente' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_conferir_commit_runtime() FROM PUBLIC, korus_runtime;

DO $$
DECLARE tabela TEXT;
BEGIN
    FOREACH tabela IN ARRAY ARRAY['ordens_servico', 'ordens_servico_identificadores',
        'ordens_servico_checklist_itens', 'ordens_servico_custodia_eventos',
        'ordens_servico_propostas', 'ordens_servico_recibo_eventos'] LOOP
        EXECUTE format('CREATE TRIGGER os_limite_insert BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.korus_os_limitar_insert_runtime()', tabela);
    END LOOP;
    FOREACH tabela IN ARRAY ARRAY['ordens_servico', 'ordens_servico_identificadores',
        'ordens_servico_checklist_itens', 'ordens_servico_custodia_eventos',
        'ordens_servico_propostas', 'ordens_servico_proposta_itens', 'ordens_servico_recibo_eventos', 'eventos_auditoria'] LOOP
        EXECUTE format('CREATE CONSTRAINT TRIGGER os_agregado_commit AFTER INSERT OR UPDATE ON public.%I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.korus_os_conferir_commit_runtime()', tabela);
    END LOOP;
END $$;

COMMIT;
