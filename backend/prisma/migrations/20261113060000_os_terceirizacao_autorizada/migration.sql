BEGIN;

-- Contrato aprovado na revisão #117: escopo imutável e prestador acordado opcional.
-- NULL identifica propostas históricas; não fabrica consentimento nem reescreve recibos.
ALTER TABLE public.ordens_servico_propostas ADD COLUMN terceirizacoes JSONB;
ALTER TABLE public.ordens_servico_propostas ALTER COLUMN terceirizacoes SET DEFAULT '[]'::JSONB;
ALTER TABLE public.ordens_servico_custodia_terceiros
  ADD COLUMN numero_versao INTEGER,
  ADD COLUMN terceirizacao_id UUID,
  ADD CONSTRAINT os_custodia_proposta_fkey FOREIGN KEY (os_id, numero_versao)
    REFERENCES public.ordens_servico_propostas(os_id, numero_versao)
    ON DELETE RESTRICT ON UPDATE RESTRICT NOT VALID;
-- Legado permanece NULL. Novas saídas são obrigadas a informar o vínculo pelo trigger.
ALTER TABLE public.ordens_servico_custodia_terceiros
  ADD CONSTRAINT os_custodia_vinculo_check CHECK (
    (numero_versao IS NULL AND terceirizacao_id IS NULL) OR
    (tipo = 'SAIDA_TERCEIRO' AND numero_versao IS NOT NULL AND numero_versao > 0 AND terceirizacao_id IS NOT NULL)
  ) NOT VALID;

CREATE FUNCTION public.korus_os_validar_terceirizacoes() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE item JSONB; ids TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.terceirizacoes IS DISTINCT FROM OLD.terceirizacoes THEN
      RAISE EXCEPTION 'terceirização publicada é imutável' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.terceirizacoes IS NULL OR jsonb_typeof(NEW.terceirizacoes) <> 'array' THEN
    RAISE EXCEPTION 'lista de terceirizações inválida' USING ERRCODE = '23514';
  END IF;
  IF jsonb_array_length(NEW.terceirizacoes) > 100 THEN
    RAISE EXCEPTION 'limite de terceirizações excedido' USING ERRCODE = '23514';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(NEW.terceirizacoes) LOOP
    IF jsonb_typeof(item) <> 'object' THEN
      RAISE EXCEPTION 'terceirização inválida' USING ERRCODE = '23514';
    END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(item)) <> 3
       OR NOT item ?& ARRAY['id','escopo','prestadorAcordado']
       OR jsonb_typeof(item->'id') <> 'string'
       OR (item->>'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       OR (item->>'id') = ANY(ids)
       OR jsonb_typeof(item->'escopo') <> 'string'
       OR length(item->>'escopo') NOT BETWEEN 1 AND 2000
       OR (item->>'escopo') !~ '[^[:space:]]'
       OR (item->'prestadorAcordado' <> 'null'::JSONB AND
         (jsonb_typeof(item->'prestadorAcordado') <> 'string'
          OR length(item->>'prestadorAcordado') NOT BETWEEN 1 AND 500
          OR (item->>'prestadorAcordado') !~ '[^[:space:]]')) THEN
      RAISE EXCEPTION 'terceirização inválida' USING ERRCODE = '23514';
    END IF;
    ids := array_append(ids, item->>'id');
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_os_validar_terceirizacoes() FROM PUBLIC, korus_runtime;
CREATE TRIGGER os_proposta_terceirizacoes
BEFORE INSERT OR UPDATE ON public.ordens_servico_propostas
FOR EACH ROW EXECUTE FUNCTION public.korus_os_validar_terceirizacoes();

CREATE OR REPLACE FUNCTION public.korus_os_snapshot_proposta(proposta_uuid UUID) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT jsonb_build_object(
    'numeroVersao', p.numero_versao, 'tipo', p.tipo, 'diagnostico', p.diagnostico,
    'taxaDiagnostico', NULL, 'valorTotal', p.valor_total::TEXT,
    'condicoes', p.condicoes, 'condicoesGarantia', p.condicoes_garantia,
    'itens', COALESCE((SELECT jsonb_agg(jsonb_build_object('descricao', i.descricao,
      'quantidade', i.quantidade, 'valorUnitario', i.valor_unitario::TEXT)
      ORDER BY i.sequencia) FROM public.ordens_servico_proposta_itens i
      WHERE i.proposta_id = p.id), '[]'::JSONB))
  || CASE WHEN p.terceirizacoes IS NULL THEN '{}'::JSONB
     ELSE jsonb_build_object('terceirizacoes', p.terceirizacoes) END
  FROM public.ordens_servico_propostas p WHERE p.id = proposta_uuid;
$$;

CREATE OR REPLACE FUNCTION public.korus_os_conteudo_recibo(os_uuid UUID, versao INTEGER) RETURNS JSONB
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
    ) || CASE WHEN versao = 2 THEN (SELECT jsonb_build_object('proposta', public.korus_os_snapshot_proposta(p.id))
        FROM public.ordens_servico_propostas p WHERE p.os_id = os.id AND p.numero_versao = 1)
    ELSE '{}'::JSONB END
    FROM public.ordens_servico os WHERE os.id = os_uuid;
$$;

CREATE OR REPLACE FUNCTION public.korus_os_consultar_link(p_hash CHAR(64)) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE l public.ordens_servico_links_decisao%ROWTYPE;
  p public.ordens_servico_propostas%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.ordens_servico_links_decisao WHERE token_hash = p_hash;
  IF l.id IS NULL OR l.revogado_em IS NOT NULL OR l.consumido_em IS NOT NULL
     OR l.expira_em <= clock_timestamp()
     OR NOT EXISTS (SELECT 1 FROM public.filiais f JOIN public.empresas e
       ON e.id = f.empresa_id WHERE f.id = l.filial_id
         AND f.empresa_id = l.empresa_id AND f.ativa AND e.status = 'ATIVA')
    THEN RETURN NULL; END IF;
  SELECT * INTO p FROM public.ordens_servico_propostas WHERE id = l.proposta_id;
  IF p.id IS NULL OR p.numero_versao <> l.numero_versao OR p.situacao <> 'AGUARDANDO_DECISAO'
     OR NOT EXISTS (SELECT 1 FROM public.ordens_servico os WHERE os.id = l.os_id
       AND os.situacao = 'AGUARDANDO_DECISAO'
       AND p.numero_versao = (SELECT max(numero_versao)
         FROM public.ordens_servico_propostas WHERE os_id = os.id)) THEN
    RETURN NULL;
  END IF;
  PERFORM set_config('app.current_empresa_id', l.empresa_id::TEXT, true);
  PERFORM set_config('app.current_filial_id', l.filial_id::TEXT, true);
  RETURN jsonb_build_object('propostaId',p.id,'numeroVersao',p.numero_versao,
    'tipo',p.tipo,'diagnostico',p.diagnostico,'itens',
      public.korus_os_snapshot_proposta(p.id)->'itens',
    'valorTotal',p.valor_total::TEXT,'condicoes',p.condicoes,
    'terceirizacoes',COALESCE(p.terceirizacoes,'[]'::JSONB),
    'condicoesGarantia',p.condicoes_garantia,'expiraEm',l.expira_em);
END $$;

CREATE OR REPLACE FUNCTION public.korus_os_validar_custodia_terceiro() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE os public.ordens_servico%ROWTYPE;
  proposta public.ordens_servico_propostas%ROWTYPE;
  saidas INTEGER; retornos INTEGER; prevista JSONB;
BEGIN
  IF session_user <> 'korus_runtime' THEN RETURN NEW; END IF;
  IF NEW.empresa_id IS DISTINCT FROM
        NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
     OR NEW.filial_id IS DISTINCT FROM
        NULLIF(current_setting('app.current_filial_id', true), '')::UUID
     OR NEW.responsavel_usuario_id IS DISTINCT FROM
        NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
     OR NOT public.korus_authorization_contexto_atual_valido() THEN
    RAISE EXCEPTION 'custódia exige contexto da filial autorizada'
        USING ERRCODE = '42501';
  END IF;

  SELECT * INTO STRICT os FROM public.ordens_servico
  WHERE id = NEW.os_id AND empresa_id = NEW.empresa_id
    AND filial_id = NEW.filial_id FOR UPDATE;
  IF current_setting('app.current_perfil', true) = 'OPERACIONAL'
     AND os.tecnico_usuario_id IS DISTINCT FROM NEW.responsavel_usuario_id THEN
    RAISE EXCEPTION 'custódia exige técnico atribuído'
        USING ERRCODE = '42501';
  END IF;

  SELECT count(*) FILTER (WHERE tipo = 'SAIDA_TERCEIRO'),
         count(*) FILTER (WHERE tipo = 'RETORNO_FILIAL')
    INTO saidas, retornos
  FROM public.ordens_servico_custodia_terceiros
  WHERE os_id = NEW.os_id;

  SELECT * INTO proposta FROM public.ordens_servico_propostas
  WHERE os_id = NEW.os_id ORDER BY numero_versao DESC LIMIT 1;
  IF proposta.id IS NULL OR proposta.situacao <> 'AUTORIZADA' THEN
    RAISE EXCEPTION 'custódia externa exige proposta autorizada vigente'
        USING ERRCODE = '23514';
  END IF;

  IF NEW.tipo = 'SAIDA_TERCEIRO' THEN
    SELECT value INTO prevista FROM jsonb_array_elements(COALESCE(proposta.terceirizacoes, '[]'::JSONB))
      WHERE value->>'id' = NEW.terceirizacao_id::TEXT;
    IF NEW.numero_versao IS DISTINCT FROM proposta.numero_versao
       OR prevista IS NULL
       OR NOT EXISTS (SELECT 1 FROM public.ordens_servico_decisoes d
         WHERE d.proposta_id = proposta.id AND d.tipo = 'AUTORIZADA')
       OR (prevista->>'prestadorAcordado' IS NOT NULL AND
         lower(btrim(regexp_replace(prevista->>'prestadorAcordado', '\s+', ' ', 'g')))
           IS DISTINCT FROM lower(btrim(regexp_replace(NEW.observacao, '\s+', ' ', 'g')))) THEN
      RAISE EXCEPTION 'saída incompatível com terceirização autorizada vigente'
        USING ERRCODE = '23514';
    END IF;
    IF os.situacao NOT IN ('AUTORIZADA', 'EM_EXECUCAO')
       OR saidas <> retornos
       OR NEW.observacao IS NULL OR NEW.observacao !~ '[^[:space:]]' THEN
      RAISE EXCEPTION 'saída exige autorização vigente e prestador identificado'
          USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.tipo = 'RETORNO_FILIAL' THEN
    IF os.situacao <> 'EM_TERCEIRO' OR saidas <> retornos + 1 THEN
      RAISE EXCEPTION 'retorno exige OS em custódia do prestador'
          USING ERRCODE = '23514';
    END IF;
  ELSE
    RAISE EXCEPTION 'tipo de custódia externa inválido'
        USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

COMMIT;
