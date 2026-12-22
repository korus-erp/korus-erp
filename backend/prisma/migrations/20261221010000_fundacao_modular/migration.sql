BEGIN;

ALTER TABLE public.empresas ADD COLUMN segmento VARCHAR(80),
  ADD CONSTRAINT empresas_segmento_check CHECK (
    segmento IS NULL OR (segmento <> '' AND segmento = btrim(segmento)
      AND segmento !~ '[[:cntrl:]]')
  );

CREATE TABLE public.modulos_catalogo (
  codigo VARCHAR(32) PRIMARY KEY CHECK (codigo ~ '^[A-Z][A-Z0-9_]*$'),
  disponivel BOOLEAN NOT NULL,
  padrao_habilitado BOOLEAN NOT NULL
);
CREATE TABLE public.empresas_configuracoes_modulares (
  empresa_id UUID PRIMARY KEY REFERENCES public.empresas(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  versao BIGINT NOT NULL DEFAULT 1 CHECK (versao > 0),
  atualizada_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE public.empresas_modulos (
  empresa_id UUID NOT NULL REFERENCES public.empresas_configuracoes_modulares(empresa_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  codigo VARCHAR(32) NOT NULL REFERENCES public.modulos_catalogo(codigo)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  habilitado BOOLEAN NOT NULL,
  PRIMARY KEY (empresa_id, codigo)
);
CREATE INDEX empresas_modulos_codigo_empresa_id_idx ON public.empresas_modulos(codigo, empresa_id);

ALTER TABLE public.empresas_configuracoes_modulares ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.empresas_configuracoes_modulares FORCE ROW LEVEL SECURITY;
ALTER TABLE public.empresas_modulos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.empresas_modulos FORCE ROW LEVEL SECURITY;
CREATE POLICY empresas_configuracoes_modulares_migrator ON public.empresas_configuracoes_modulares
  TO korus_migrator USING (true) WITH CHECK (true);
CREATE POLICY empresas_modulos_migrator ON public.empresas_modulos
  TO korus_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON public.modulos_catalogo, public.empresas_configuracoes_modulares,
  public.empresas_modulos FROM PUBLIC, korus_runtime;

INSERT INTO public.modulos_catalogo (codigo, disponivel, padrao_habilitado) VALUES
  ('CATALOGO', true, true),
  ('ESTOQUE', true, true),
  ('CLIENTES', true, true),
  ('VENDAS_CAIXA', true, true),
  ('ORDENS_SERVICO', true, false),
  ('ORCAMENTOS', false, false),
  ('ENCOMENDAS', false, false),
  ('ENTREGAS', false, false),
  ('FISCAL', false, false),
  ('WHITE_LABEL', false, false);

CREATE FUNCTION public.korus_modulos_dependencias()
RETURNS TABLE (codigo TEXT, requisito TEXT)
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  VALUES ('ESTOQUE', 'CATALOGO'),
         ('VENDAS_CAIXA', 'CATALOGO'),
         ('VENDAS_CAIXA', 'ESTOQUE'),
         ('ORDENS_SERVICO', 'CLIENTES'),
         ('ORDENS_SERVICO', 'ESTOQUE'),
         ('ORDENS_SERVICO', 'VENDAS_CAIXA')
$$;

CREATE FUNCTION public.korus_modulos_grafo_valido() RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  WITH RECURSIVE arestas AS MATERIALIZED (
    SELECT * FROM public.korus_modulos_dependencias()
  ), caminhos(codigo, requisito) AS (
    SELECT codigo, requisito FROM arestas
    UNION
    SELECT c.codigo, a.requisito FROM caminhos c JOIN arestas a ON a.codigo = c.requisito
  )
  SELECT NOT EXISTS (SELECT 1 FROM caminhos WHERE codigo = requisito)
    AND NOT EXISTS (
      SELECT 1 FROM arestas a
      LEFT JOIN public.modulos_catalogo m ON m.codigo = a.codigo
      LEFT JOIN public.modulos_catalogo r ON r.codigo = a.requisito
      WHERE m.codigo IS NULL OR r.codigo IS NULL
    )
$$;

CREATE FUNCTION public.korus_estado_modular_valido(p_estado JSONB) RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT p_estado IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.modulos_catalogo m
      FULL JOIN jsonb_each(p_estado) e ON e.key = m.codigo
      WHERE m.codigo IS NULL OR e.key IS NULL OR jsonb_typeof(e.value) <> 'boolean'
        OR (e.value = 'true'::JSONB AND NOT m.disponivel)
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.korus_modulos_dependencias() d
      WHERE p_estado->d.codigo = 'true'::JSONB AND p_estado->d.requisito IS DISTINCT FROM 'true'::JSONB
    )
$$;

CREATE FUNCTION public.korus_modulos_empresa_nova() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE estado JSONB;
BEGIN
  SELECT jsonb_object_agg(codigo, disponivel AND padrao_habilitado) INTO estado
    FROM public.modulos_catalogo;
  IF NOT public.korus_modulos_grafo_valido() OR public.korus_estado_modular_valido(estado) IS NOT TRUE THEN
    RAISE EXCEPTION 'Configuração inicial de módulos inválida';
  END IF;
  INSERT INTO public.empresas_configuracoes_modulares(empresa_id) VALUES (NEW.id);
  INSERT INTO public.empresas_modulos(empresa_id, codigo, habilitado)
    SELECT NEW.id, e.key, e.value::BOOLEAN FROM jsonb_each(estado) e;
  RETURN NEW;
END $$;

-- Before MOD-01 every company could use the verified surfaces (including OS)
-- subject to its profile and operational state. Preserve that baseline, including
-- for blocked companies, while only initializing companies without configuration.
CREATE FUNCTION public.korus_backfill_modulos() RETURNS VOID
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE estado JSONB;
BEGIN
  SELECT jsonb_object_agg(codigo, disponivel AND (padrao_habilitado OR codigo = 'ORDENS_SERVICO'))
    INTO estado FROM public.modulos_catalogo;
  IF NOT public.korus_modulos_grafo_valido() OR public.korus_estado_modular_valido(estado) IS NOT TRUE THEN
    RAISE EXCEPTION 'Configuração de backfill de módulos inválida';
  END IF;
  WITH novas AS (
    INSERT INTO public.empresas_configuracoes_modulares(empresa_id)
      SELECT id FROM public.empresas
      ON CONFLICT (empresa_id) DO NOTHING
      RETURNING empresa_id
  )
  INSERT INTO public.empresas_modulos(empresa_id, codigo, habilitado)
    SELECT novas.empresa_id, e.key, e.value::BOOLEAN FROM novas CROSS JOIN jsonb_each(estado) e;
END $$;

CREATE TRIGGER empresas_modulos_iniciais AFTER INSERT ON public.empresas
  FOR EACH ROW EXECUTE FUNCTION public.korus_modulos_empresa_nova();

CREATE FUNCTION public.korus_admin_consultar_modulos(p_empresa UUID) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE resultado JSONB; estado JSONB;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Acesso administrativo necessário' USING ERRCODE = 'K0403';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.empresas WHERE id = p_empresa) THEN
    RAISE EXCEPTION 'Empresa não encontrada' USING ERRCODE = 'K0404';
  END IF;
  SELECT jsonb_object_agg(codigo, habilitado) INTO estado
    FROM public.empresas_modulos WHERE empresa_id = p_empresa;
  IF NOT public.korus_modulos_grafo_valido() OR public.korus_estado_modular_valido(estado) IS NOT TRUE THEN
    RAISE EXCEPTION 'Configuração de módulos inválida';
  END IF;
  SELECT jsonb_build_object('empresaId', c.empresa_id, 'versao', c.versao::TEXT,
    'modulos', (SELECT jsonb_agg(jsonb_build_object(
      'codigo', m.codigo, 'disponivel', m.disponivel, 'habilitado', estado->m.codigo,
      'dependencias', ARRAY(SELECT d.requisito FROM public.korus_modulos_dependencias() d
        WHERE d.codigo = m.codigo ORDER BY d.requisito),
      'dependentesHabilitados', ARRAY(SELECT d.codigo FROM public.korus_modulos_dependencias() d
        WHERE d.requisito = m.codigo AND estado->d.codigo = 'true'::JSONB ORDER BY d.codigo)
    ) ORDER BY m.codigo) FROM public.modulos_catalogo m))
    INTO resultado FROM public.empresas_configuracoes_modulares c WHERE c.empresa_id = p_empresa;
  IF NOT FOUND THEN RAISE EXCEPTION 'Configuração de módulos ausente'; END IF;
  RETURN resultado;
END $$;

CREATE FUNCTION public.korus_admin_alterar_modulos(p_empresa UUID, p_versao BIGINT,
  p_alteracoes JSONB, p_justificativa TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  versao_atual BIGINT;
  antes JSONB;
  desejado JSONB;
  alterados_antes JSONB;
  alterados_depois JSONB;
  motivo TEXT;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Acesso administrativo necessário' USING ERRCODE = 'K0403';
  END IF;
  IF p_versao IS NULL OR p_versao < 1 OR p_justificativa IS NULL
    OR char_length(p_justificativa) NOT BETWEEN 1 AND 500
    OR p_justificativa <> btrim(p_justificativa) OR p_justificativa ~ '[[:cntrl:]]'
    OR jsonb_typeof(p_alteracoes) IS DISTINCT FROM 'object'
    OR p_alteracoes = '{}'::JSONB
  THEN RAISE EXCEPTION 'Alteração de módulos inválida' USING ERRCODE = 'K0400'; END IF;
  IF EXISTS (
      SELECT 1 FROM jsonb_each(p_alteracoes) a
      LEFT JOIN public.modulos_catalogo m ON m.codigo = a.key
      WHERE m.codigo IS NULL OR jsonb_typeof(a.value) <> 'boolean'
    )
  THEN RAISE EXCEPTION 'Alteração de módulos inválida' USING ERRCODE = 'K0400'; END IF;

  SELECT versao INTO versao_atual FROM public.empresas_configuracoes_modulares
    WHERE empresa_id = p_empresa FOR UPDATE;
  IF NOT FOUND THEN
    IF NOT EXISTS (SELECT 1 FROM public.empresas WHERE id = p_empresa) THEN
      RAISE EXCEPTION 'Empresa não encontrada' USING ERRCODE = 'K0404';
    END IF;
    RAISE EXCEPTION 'Configuração de módulos ausente';
  END IF;
  IF versao_atual <> p_versao THEN
    RAISE EXCEPTION 'Versão defasada' USING ERRCODE = 'K0409';
  END IF;
  SELECT jsonb_object_agg(codigo, habilitado) INTO antes
    FROM public.empresas_modulos WHERE empresa_id = p_empresa;
  IF NOT public.korus_modulos_grafo_valido() OR public.korus_estado_modular_valido(antes) IS NOT TRUE THEN
    RAISE EXCEPTION 'Configuração de módulos inválida';
  END IF;

  desejado := antes || p_alteracoes;
  IF public.korus_estado_modular_valido(desejado) IS NOT TRUE THEN
    RAISE EXCEPTION 'Disponibilidade ou dependências incompatíveis' USING ERRCODE = 'K0409';
  END IF;
  IF antes = desejado THEN RETURN public.korus_admin_consultar_modulos(p_empresa); END IF;

  SELECT jsonb_object_agg(a.key, antes->a.key), jsonb_object_agg(a.key, a.value)
    INTO alterados_antes, alterados_depois
    FROM jsonb_each(p_alteracoes) a WHERE antes->a.key IS DISTINCT FROM a.value;
  UPDATE public.empresas_modulos m SET habilitado = d.value::BOOLEAN
    FROM jsonb_each(alterados_depois) d WHERE m.empresa_id = p_empresa AND m.codigo = d.key;
  UPDATE public.empresas_configuracoes_modulares
    SET versao = versao_atual + 1, atualizada_em = clock_timestamp()
    WHERE empresa_id = p_empresa;

  motivo := public.korus_auditoria_texto(regexp_replace(p_justificativa,
    '\m([[:alnum:]]{2}\.[[:alnum:]]{3}\.[[:alnum:]]{3}/[[:alnum:]]{4}-[0-9]{2}|[0-9]{14}|[A-Z0-9]{12}[0-9]{2})\M',
    '[CNPJ OMITIDO]', 'gi'));
  -- Audit inside the only granted mutation. A caller cannot persist the
  -- configuration separately from the audit or supply the actor.
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade,
    entidade_id, resultado, escopo, empresa_id, filial_id, antes, depois)
  VALUES (gen_random_uuid(), 'USUARIO', NULLIF(current_setting('app.current_usuario_id', true), '')::UUID,
    'ALTERAR_MODULOS_EMPRESA', 'EMPRESA', p_empresa, 'SUCESSO', 'ADMINISTRATIVO', p_empresa, NULL,
    jsonb_build_object('versao', versao_atual::TEXT, 'modulos', alterados_antes),
    jsonb_build_object('versao', (versao_atual + 1)::TEXT, 'modulos', alterados_depois, 'justificativa', motivo));

  RETURN public.korus_admin_consultar_modulos(p_empresa);
END $$;

-- Keep the existing cadastral commands and their validations available. These
-- overloads add the optional field to the same authorized transaction.
CREATE OR REPLACE FUNCTION public.korus_admin_empresa_json(e public.empresas) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object('id', e.id, 'razaoSocial', e.razao_social,
    'nomeFantasia', e.nome_fantasia, 'cnpj', e.cnpj, 'status', e.status,
    'segmento', e.segmento, 'createdAt', e.created_at, 'updatedAt', e.updated_at)
$$;

CREATE FUNCTION public.korus_admin_criar_empresa(p_razao TEXT, p_fantasia TEXT,
  p_cnpj TEXT, p_nome TEXT, p_filial_cnpj TEXT, p_endereco TEXT, p_contato TEXT, p_segmento TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE dados JSONB; e public.empresas%ROWTYPE;
BEGIN
  dados := public.korus_admin_criar_empresa(p_razao, p_fantasia, p_cnpj, p_nome, p_filial_cnpj, p_endereco, p_contato);
  IF p_segmento IS NULL THEN RETURN dados; END IF;
  UPDATE public.empresas SET segmento = p_segmento WHERE id = (dados->>'id')::UUID RETURNING * INTO e;
  RETURN public.korus_admin_empresa_json(e);
END $$;

CREATE FUNCTION public.korus_admin_editar_empresa(p_id UUID, p_razao TEXT,
  p_fantasia TEXT, p_cnpj TEXT, p_segmento TEXT)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE dados JSONB; e public.empresas%ROWTYPE;
BEGIN
  dados := public.korus_admin_editar_empresa(p_id, p_razao, p_fantasia, p_cnpj);
  IF dados->>'segmento' IS NOT DISTINCT FROM p_segmento THEN RETURN dados; END IF;
  UPDATE public.empresas SET segmento = p_segmento WHERE id = p_id RETURNING * INTO e;
  RETURN public.korus_admin_empresa_json(e);
END $$;

REVOKE ALL ON FUNCTION public.korus_modulos_dependencias(), public.korus_modulos_grafo_valido(),
  public.korus_estado_modular_valido(JSONB), public.korus_modulos_empresa_nova(),
  public.korus_backfill_modulos(), public.korus_admin_consultar_modulos(UUID),
  public.korus_admin_alterar_modulos(UUID, BIGINT, JSONB, TEXT),
  public.korus_admin_criar_empresa(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT),
  public.korus_admin_editar_empresa(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_admin_consultar_modulos(UUID),
  public.korus_admin_alterar_modulos(UUID, BIGINT, JSONB, TEXT),
  public.korus_admin_criar_empresa(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT),
  public.korus_admin_editar_empresa(UUID, TEXT, TEXT, TEXT, TEXT) TO korus_runtime;

SELECT public.korus_backfill_modulos();

COMMIT;
