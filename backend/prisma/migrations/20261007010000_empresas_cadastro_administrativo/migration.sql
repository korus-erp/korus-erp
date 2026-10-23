BEGIN;

-- Existing installations must stage these columns and supply real cadastral
-- values before applying this migration. Never infer names/CNPJ from a branch.
ALTER TABLE public.empresas
  ADD COLUMN IF NOT EXISTS razao_social TEXT,
  ADD COLUMN IF NOT EXISTS nome_fantasia TEXT,
  ADD COLUMN IF NOT EXISTS cnpj CHAR(14);

DO $$
DECLARE cadastro_existente RECORD; i INTEGER; soma INTEGER; d1 INTEGER; d2 INTEGER;
  pesos1 INTEGER[] := ARRAY[5,4,3,2,9,8,7,6,5,4,3,2];
  pesos2 INTEGER[] := ARRAY[6,5,4,3,2,9,8,7,6,5,4,3];
BEGIN
  IF EXISTS (SELECT 1 FROM public.empresas WHERE razao_social IS NULL OR btrim(razao_social) = '' OR nome_fantasia IS NULL OR btrim(nome_fantasia) = '' OR cnpj IS NULL) THEN
    RAISE EXCEPTION 'Preencha os dados cadastrais reais das empresas antes de aplicar a migration da issue 34';
  END IF;
  FOR cadastro_existente IN SELECT cnpj FROM public.empresas LOOP
    IF cadastro_existente.cnpj !~ '^[A-Z0-9]{12}[0-9]{2}$' OR cadastro_existente.cnpj ~ '^([0-9])\1{13}$' THEN
      RAISE EXCEPTION 'CNPJ empresarial existente inválido; corrija os dados reais antes da migration';
    END IF;
    soma := 0;
    FOR i IN 1..12 LOOP soma := soma + (ascii(substr(cadastro_existente.cnpj, i, 1)) - 48) * pesos1[i]; END LOOP;
    d1 := CASE WHEN soma % 11 < 2 THEN 0 ELSE 11 - soma % 11 END;
    soma := d1 * 2;
    FOR i IN 1..12 LOOP soma := soma + (ascii(substr(cadastro_existente.cnpj, i, 1)) - 48) * pesos2[i]; END LOOP;
    d2 := CASE WHEN soma % 11 < 2 THEN 0 ELSE 11 - soma % 11 END;
    IF substr(cadastro_existente.cnpj, 13, 2) <> (d1::TEXT || d2::TEXT) THEN
      RAISE EXCEPTION 'CNPJ empresarial existente inválido; corrija os dados reais antes da migration';
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.filiais f JOIN public.empresas e ON e.id = f.empresa_id WHERE left(f.cnpj, 8) <> left(e.cnpj, 8)) THEN
    RAISE EXCEPTION 'Raiz de CNPJ incompatível com as filiais; corrija os dados reais antes da migration';
  END IF;
  IF EXISTS (SELECT 1 FROM public.filiais f JOIN public.empresas e ON e.cnpj = f.cnpj WHERE f.empresa_id <> e.id) THEN
    RAISE EXCEPTION 'CNPJ empresarial colide com filial de outra empresa; corrija os dados reais antes da migration';
  END IF;
END $$;

ALTER TABLE public.empresas
  ALTER COLUMN razao_social SET NOT NULL,
  ALTER COLUMN nome_fantasia SET NOT NULL,
  ALTER COLUMN cnpj SET NOT NULL,
  ADD CONSTRAINT empresas_razao_social_check CHECK (btrim(razao_social) <> ''),
  ADD CONSTRAINT empresas_nome_fantasia_check CHECK (btrim(nome_fantasia) <> ''),
  ADD CONSTRAINT empresas_cnpj_formato_check CHECK (cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$');
CREATE UNIQUE INDEX empresas_cnpj_key ON public.empresas(cnpj);

-- Fixed projections and commands use the migrator's existing explicit RLS
-- policy, like authentication. No BYPASSRLS, runtime table grants or branch
-- read policies are added. PUBLIC never receives EXECUTE.
CREATE FUNCTION public.korus_admin_autorizado() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT current_setting('app.current_access', true) = 'ADMINISTRATIVE'
    AND current_setting('app.current_perfil', true) = 'SUPER_ADMIN'
    AND EXISTS (SELECT 1 FROM public.usuarios u
      WHERE u.id = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
        AND u.perfil = 'SUPER_ADMIN' AND u.estado = 'ATIVA' AND u.habilitada
        AND u.empresa_id IS NULL AND u.filial_id IS NULL)
$$;

CREATE FUNCTION public.korus_admin_contexto(p_usuario UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- Lock the principal until mutations and their audit event commit.
  PERFORM 1 FROM public.usuarios u WHERE u.id = p_usuario
    AND u.perfil = 'SUPER_ADMIN' AND u.estado = 'ATIVA' AND u.habilitada
    AND u.empresa_id IS NULL AND u.filial_id IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Acesso administrativo necessário' USING ERRCODE = 'K0403'; END IF;
  PERFORM set_config('app.current_usuario_id', p_usuario::TEXT, true),
    set_config('app.current_perfil', 'SUPER_ADMIN', true),
    set_config('app.current_access', 'ADMINISTRATIVE', true),
    set_config('app.current_empresa_id', '00000000-0000-0000-0000-000000000000', true),
    set_config('app.current_filial_id', '', true);
END $$;

CREATE FUNCTION public.korus_admin_empresa_json(e public.empresas) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT jsonb_build_object('id', e.id, 'razaoSocial', e.razao_social,
    'nomeFantasia', e.nome_fantasia, 'cnpj', e.cnpj, 'status', e.status,
    'createdAt', e.created_at, 'updatedAt', e.updated_at)
$$;

CREATE FUNCTION public.korus_admin_criar_empresa(p_razao TEXT, p_fantasia TEXT,
  p_cnpj TEXT, p_nome TEXT, p_filial_cnpj TEXT, p_endereco TEXT, p_contato TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE e public.empresas%ROWTYPE;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403'; END IF;
  IF p_razao IS NULL OR btrim(p_razao) = '' OR p_fantasia IS NULL OR btrim(p_fantasia) = ''
    OR p_nome IS NULL OR btrim(p_nome) = '' OR p_endereco IS NULL OR btrim(p_endereco) = ''
    OR p_contato IS NULL OR btrim(p_contato) = '' OR p_cnpj IS NULL OR p_filial_cnpj IS NULL
    OR p_cnpj !~ '^[A-Z0-9]{12}[0-9]{2}$' OR p_filial_cnpj !~ '^[A-Z0-9]{12}[0-9]{2}$'
    OR left(p_cnpj, 8) <> left(p_filial_cnpj, 8)
  THEN RAISE EXCEPTION 'Cadastro inválido' USING ERRCODE = 'K0400'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(left(p_cnpj, 8), 34));
  IF EXISTS (SELECT 1 FROM public.empresas WHERE cnpj IN (p_cnpj, p_filial_cnpj))
    OR EXISTS (SELECT 1 FROM public.filiais WHERE cnpj IN (p_cnpj, p_filial_cnpj))
  THEN RAISE EXCEPTION 'CNPJ já cadastrado' USING ERRCODE = 'K0409'; END IF;
  INSERT INTO public.empresas(id, razao_social, nome_fantasia, cnpj, status, updated_at)
    VALUES (gen_random_uuid(), btrim(p_razao), btrim(p_fantasia), p_cnpj, 'ATIVA', CURRENT_TIMESTAMP) RETURNING * INTO e;
  INSERT INTO public.filiais(id, empresa_id, nome, cnpj, endereco, contato, ativa, updated_at)
    VALUES (gen_random_uuid(), e.id, btrim(p_nome), p_filial_cnpj, btrim(p_endereco), btrim(p_contato), true, CURRENT_TIMESTAMP);
  RETURN public.korus_admin_empresa_json(e);
EXCEPTION WHEN unique_violation THEN
  -- Only business CNPJ constraints are converted; unexpected uniqueness fails closed.
  DECLARE constraint_name TEXT;
  BEGIN
    GET STACKED DIAGNOSTICS constraint_name = CONSTRAINT_NAME;
    IF constraint_name IN ('empresas_cnpj_key', 'filiais_cnpj_key') THEN
      RAISE EXCEPTION 'CNPJ já cadastrado' USING ERRCODE = 'K0409';
    END IF;
    RAISE;
  END;
END $$;

CREATE FUNCTION public.korus_admin_listar_empresas(p_busca TEXT, p_cnpj TEXT, p_status TEXT, p_pagina INTEGER, p_limite INTEGER) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE resultado JSONB;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403'; END IF;
  IF p_pagina IS NULL OR p_pagina < 1 OR p_pagina > 100000 OR p_limite IS NULL OR p_limite < 1 OR p_limite > 100
    OR (p_status IS NOT NULL AND p_status NOT IN ('ATIVA', 'BLOQUEADA'))
  THEN RAISE EXCEPTION 'Busca inválida' USING ERRCODE = 'K0400'; END IF;
  -- One statement gives rows and count the same snapshot. Search is literal,
  -- case insensitive substring matching, never SQL wildcards or dynamic SQL.
  WITH filtradas AS MATERIALIZED (
    SELECT e.* FROM public.empresas e WHERE
      (p_busca IS NULL OR strpos(lower(e.razao_social), lower(p_busca)) > 0 OR strpos(lower(e.nome_fantasia), lower(p_busca)) > 0)
      AND (p_cnpj IS NULL OR e.cnpj = p_cnpj) AND (p_status IS NULL OR e.status::TEXT = p_status)
  ), pagina AS (
    SELECT f.* FROM filtradas f ORDER BY f.created_at DESC, f.id DESC LIMIT p_limite OFFSET (p_pagina - 1) * p_limite
  )
  SELECT jsonb_build_object('itens', COALESCE((SELECT jsonb_agg(public.korus_admin_empresa_json(p::public.empresas) ORDER BY p.created_at DESC, p.id DESC) FROM pagina p), '[]'::JSONB), 'total', (SELECT count(*) FROM filtradas)) INTO resultado;
  RETURN resultado;
END $$;

CREATE FUNCTION public.korus_admin_consultar_empresa(p_id UUID, p_bloquear BOOLEAN) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE e public.empresas%ROWTYPE;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403'; END IF;
  IF p_bloquear THEN SELECT * INTO e FROM public.empresas WHERE id = p_id FOR UPDATE;
  ELSE SELECT * INTO e FROM public.empresas WHERE id = p_id; END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Empresa não encontrada' USING ERRCODE = 'K0404'; END IF;
  RETURN public.korus_admin_empresa_json(e);
END $$;

CREATE FUNCTION public.korus_admin_editar_empresa(p_id UUID, p_razao TEXT, p_fantasia TEXT, p_cnpj TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE e public.empresas%ROWTYPE; raiz TEXT; constraint_name TEXT;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403'; END IF;
  IF p_razao IS NULL OR btrim(p_razao) = '' OR p_fantasia IS NULL OR btrim(p_fantasia) = '' OR p_cnpj IS NULL OR p_cnpj !~ '^[A-Z0-9]{12}[0-9]{2}$'
  THEN RAISE EXCEPTION 'Cadastro inválido' USING ERRCODE = 'K0400'; END IF;
  SELECT * INTO e FROM public.empresas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Empresa não encontrada' USING ERRCODE = 'K0404'; END IF;
  FOR raiz IN SELECT DISTINCT r FROM unnest(ARRAY[left(e.cnpj, 8), left(p_cnpj, 8)]) r ORDER BY r LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(raiz, 34));
  END LOOP;
  PERFORM 1 FROM public.filiais WHERE empresa_id = p_id ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.empresas WHERE id <> p_id AND cnpj = p_cnpj)
    OR EXISTS (SELECT 1 FROM public.filiais WHERE cnpj = p_cnpj AND (empresa_id <> p_id OR cnpj <> e.cnpj))
  THEN RAISE EXCEPTION 'CNPJ já cadastrado' USING ERRCODE = 'K0409'; END IF;
  IF left(e.cnpj, 8) <> left(p_cnpj, 8) AND EXISTS (
    SELECT 1 FROM public.filiais WHERE empresa_id = p_id AND cnpj <> e.cnpj)
  THEN RAISE EXCEPTION 'Filiais com CNPJ próprio impedem mudança de raiz' USING ERRCODE = 'K0400'; END IF;
  IF e.cnpj <> p_cnpj THEN
    UPDATE public.filiais SET cnpj = p_cnpj, updated_at = CURRENT_TIMESTAMP WHERE empresa_id = p_id AND cnpj = e.cnpj;
  END IF;
  UPDATE public.empresas SET razao_social = btrim(p_razao), nome_fantasia = btrim(p_fantasia), cnpj = p_cnpj, updated_at = CURRENT_TIMESTAMP WHERE id = p_id RETURNING * INTO e;
  RETURN public.korus_admin_empresa_json(e);
EXCEPTION WHEN unique_violation THEN
  GET STACKED DIAGNOSTICS constraint_name = CONSTRAINT_NAME;
  IF constraint_name IN ('empresas_cnpj_key', 'filiais_cnpj_key') THEN RAISE EXCEPTION 'CNPJ já cadastrado' USING ERRCODE = 'K0409'; END IF;
  RAISE;
END $$;

REVOKE ALL ON FUNCTION public.korus_admin_autorizado(), public.korus_admin_contexto(UUID),
  public.korus_admin_empresa_json(public.empresas), public.korus_admin_criar_empresa(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT),
  public.korus_admin_listar_empresas(TEXT, TEXT, TEXT, INTEGER, INTEGER), public.korus_admin_consultar_empresa(UUID, BOOLEAN),
  public.korus_admin_editar_empresa(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_admin_autorizado(), public.korus_admin_contexto(UUID),
  public.korus_admin_criar_empresa(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT), public.korus_admin_listar_empresas(TEXT, TEXT, TEXT, INTEGER, INTEGER),
  public.korus_admin_consultar_empresa(UUID, BOOLEAN), public.korus_admin_editar_empresa(UUID, TEXT, TEXT, TEXT) TO korus_runtime;

-- Administrative context is explicitly rejected by existing tenant policies.
-- Permit only appending the authenticated actor's company mutation event.
CREATE POLICY eventos_auditoria_empresa_admin_insert ON public.eventos_auditoria FOR INSERT TO korus_runtime WITH CHECK (
  (SELECT public.korus_admin_autorizado()) AND ator_tipo = 'USUARIO'
  AND ator_usuario_id = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
  AND escopo = 'ADMINISTRATIVO' AND entidade = 'EMPRESA' AND entidade_id = empresa_id
  AND filial_id IS NULL AND resultado = 'SUCESSO' AND acao IN ('CRIAR_EMPRESA', 'EDITAR_EMPRESA')
);

COMMIT;
