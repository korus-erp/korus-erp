BEGIN;

CREATE TYPE public.venda_estado AS ENUM (
  'EM_ANDAMENTO', 'AGUARDANDO_APROVACAO_DESCONTO', 'CONCLUIDA',
  'CANCELADA', 'EXPIRADA', 'DEVOLVIDA_PARCIAL', 'DEVOLVIDA_INTEGRAL'
);

-- O vendedor pode mudar de filial depois da venda. A policy verifica o vínculo na criação.
ALTER TABLE public.usuarios ADD UNIQUE (id, empresa_id);
ALTER TABLE public.unidades_fisicas ADD UNIQUE (id, empresa_id, filial_id, produto_id);

CREATE TABLE public.clientes (
  id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  cpf char(11) NOT NULL CHECK (cpf ~ '^[0-9]{11}$' AND cpf <> repeat(left(cpf,1),11)),
  nome text CHECK (length(btrim(nome)) BETWEEN 1 AND 120),
  telefone text CHECK (telefone ~ '^[1-9][0-9]{9,10}$'),
  UNIQUE (empresa_id, cpf),
  UNIQUE (id, empresa_id)
);

CREATE FUNCTION public.korus_clientes_apenas_complementar()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.empresa_id IS DISTINCT FROM OLD.empresa_id
     OR NEW.cpf IS DISTINCT FROM OLD.cpf
     OR (OLD.nome IS NOT NULL AND NEW.nome IS DISTINCT FROM OLD.nome)
     OR (OLD.telefone IS NOT NULL AND NEW.telefone IS DISTINCT FROM OLD.telefone) THEN
    RAISE EXCEPTION 'Dados cadastrais existentes do cliente não podem ser sobrescritos.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_clientes_apenas_complementar() FROM PUBLIC, korus_runtime;
CREATE TRIGGER clientes_apenas_complementar_trg
  BEFORE UPDATE ON public.clientes
  FOR EACH ROW EXECUTE FUNCTION public.korus_clientes_apenas_complementar();

CREATE TABLE public.vendas (
  id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL,
  filial_id uuid NOT NULL,
  vendedor_id uuid NOT NULL,
  caixa_id uuid NOT NULL,
  cliente_id uuid,
  estado public.venda_estado NOT NULL DEFAULT 'EM_ANDAMENTO',
  versao integer NOT NULL DEFAULT 1 CHECK (versao > 0),
  criada_em timestamptz(3) NOT NULL DEFAULT now(),
  expira_em timestamptz(3),
  concluida_em timestamptz(3),
  UNIQUE (id, empresa_id, filial_id),
  FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (vendedor_id, empresa_id) REFERENCES public.usuarios(id, empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (cliente_id, empresa_id) REFERENCES public.clientes(id, empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (caixa_id, empresa_id, filial_id) REFERENCES public.caixas(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT vendas_conclusao_cliente_chk CHECK (concluida_em IS NULL OR cliente_id IS NOT NULL),
  CONSTRAINT vendas_estado_concluida_em_chk CHECK (
    estado NOT IN ('CONCLUIDA','DEVOLVIDA_PARCIAL','DEVOLVIDA_INTEGRAL') OR concluida_em IS NOT NULL
  )
);
CREATE INDEX vendas_empresa_id_filial_id_criada_em_id_idx ON public.vendas(empresa_id, filial_id, criada_em, id);
CREATE INDEX vendas_empresa_id_filial_id_estado_criada_em_id_idx ON public.vendas(empresa_id, filial_id, estado, criada_em, id);
CREATE INDEX vendas_empresa_id_filial_id_vendedor_id_criada_em_id_idx ON public.vendas(empresa_id, filial_id, vendedor_id, criada_em, id);
CREATE INDEX vendas_empresa_id_filial_id_cliente_id_idx ON public.vendas(empresa_id, filial_id, cliente_id);
CREATE INDEX produtos_codigo_vendas_idx ON public.produtos(empresa_id, filial_id, codigo_barras)
  WHERE excluido_em IS NULL AND codigo_barras IS NOT NULL;

CREATE TABLE public.chaves_vendas (
  empresa_id uuid NOT NULL,
  filial_id uuid NOT NULL,
  chave_idempotencia uuid NOT NULL,
  ator_usuario_id uuid NOT NULL,
  hash_conteudo char(64) NOT NULL CHECK (hash_conteudo ~ '^[0-9a-f]{64}$'),
  acao text NOT NULL,
  venda_id uuid NOT NULL,
  estado public.venda_estado NOT NULL,
  versao integer NOT NULL,
  cliente_id uuid,
  expira_em timestamptz(3),
  ocorrido_em timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (empresa_id, chave_idempotencia),
  UNIQUE (venda_id, versao),
  CONSTRAINT chaves_vendas_acao_chk CHECK (
    (acao = 'INICIAR_VENDA' AND estado = 'EM_ANDAMENTO' AND versao = 1 AND cliente_id IS NULL AND expira_em IS NULL)
    OR (acao = 'VINCULAR_CLIENTE' AND estado = 'EM_ANDAMENTO' AND versao > 1 AND cliente_id IS NOT NULL)
  ),
  FOREIGN KEY (venda_id, empresa_id, filial_id) REFERENCES public.vendas(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (cliente_id, empresa_id) REFERENCES public.clientes(id, empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (ator_usuario_id, empresa_id) REFERENCES public.usuarios(id, empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE public.itens_venda (
  id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL,
  filial_id uuid NOT NULL,
  venda_id uuid NOT NULL,
  produto_id uuid NOT NULL,
  local_id uuid NOT NULL,
  controle_estoque text NOT NULL CHECK (controle_estoque IN ('QUANTIDADE','UNIDADES')),
  nome_produto text NOT NULL CHECK (btrim(nome_produto) <> ''),
  preco_unitario numeric(11,2) NOT NULL CHECK (preco_unitario BETWEEN 0 AND 999999999.99),
  quantidade integer NOT NULL CHECK (quantidade > 0),
  criado_em timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE (id, empresa_id, filial_id, produto_id),
  UNIQUE (id, empresa_id, filial_id),
  FOREIGN KEY (venda_id, empresa_id, filial_id) REFERENCES public.vendas(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (produto_id, empresa_id, filial_id) REFERENCES public.produtos(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (local_id, empresa_id, filial_id) REFERENCES public.locais_estoque(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX itens_venda_venda_id_criado_em_id_idx ON public.itens_venda(venda_id, criado_em, id);

CREATE TABLE public.itens_venda_unidades (
  empresa_id uuid NOT NULL,
  filial_id uuid NOT NULL,
  item_id uuid NOT NULL,
  produto_id uuid NOT NULL,
  unidade_id uuid NOT NULL,
  PRIMARY KEY (item_id, unidade_id),
  FOREIGN KEY (item_id, empresa_id, filial_id, produto_id)
    REFERENCES public.itens_venda(id, empresa_id, filial_id, produto_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (unidade_id, empresa_id, filial_id, produto_id)
    REFERENCES public.unidades_fisicas(id, empresa_id, filial_id, produto_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE public.custos_itens_venda (
  empresa_id uuid NOT NULL,
  filial_id uuid NOT NULL,
  item_id uuid PRIMARY KEY,
  preco_custo numeric(11,2) NOT NULL CHECK (preco_custo BETWEEN 0 AND 999999999.99),
  UNIQUE (item_id, empresa_id, filial_id),
  FOREIGN KEY (item_id, empresa_id, filial_id) REFERENCES public.itens_venda(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

DO $$
DECLARE tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['clientes','vendas','chaves_vendas','itens_venda','itens_venda_unidades','custos_itens_venda'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tabela);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tabela);
    EXECUTE format('CREATE POLICY migrator ON public.%I TO korus_migrator USING (true) WITH CHECK (true)', tabela);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, korus_runtime', tabela);
    EXECUTE format('GRANT SELECT ON public.%I TO korus_runtime', tabela);
    EXECUTE format($policy$
      CREATE POLICY escopo ON public.%I AS RESTRICTIVE TO korus_runtime USING (
        empresa_id = (SELECT nullif(current_setting('app.current_empresa_id',true),'')::uuid)
        AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
        AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
        %s
      )$policy$, tabela, CASE WHEN tabela = 'clientes' THEN ''
        ELSE 'AND filial_id = (SELECT nullif(current_setting(''app.current_filial_id'',true),'''')::uuid)' END);
    IF tabela <> 'custos_itens_venda' THEN
      EXECUTE format('CREATE POLICY leitura ON public.%I FOR SELECT TO korus_runtime USING (true)', tabela);
    END IF;
  END LOOP;
END $$;

CREATE POLICY leitura ON public.custos_itens_venda FOR SELECT TO korus_runtime
  USING ((SELECT current_setting('app.current_perfil',true)) = 'ADMINISTRADOR');

GRANT INSERT ON public.clientes, public.chaves_vendas TO korus_runtime;
GRANT UPDATE (nome, telefone) ON public.clientes TO korus_runtime;
GRANT INSERT (id, empresa_id, filial_id, vendedor_id, caixa_id), UPDATE (cliente_id, versao) ON public.vendas TO korus_runtime;
CREATE POLICY cadastro ON public.clientes FOR INSERT TO korus_runtime WITH CHECK (true);
CREATE POLICY complementar ON public.clientes FOR UPDATE TO korus_runtime USING (true) WITH CHECK (true);
CREATE POLICY iniciar ON public.vendas FOR INSERT TO korus_runtime WITH CHECK (
  vendedor_id = (SELECT nullif(current_setting('app.current_usuario_id',true),'')::uuid)
  AND estado = 'EM_ANDAMENTO' AND versao = 1 AND cliente_id IS NULL
  AND expira_em IS NULL AND concluida_em IS NULL
  AND EXISTS (
    SELECT 1 FROM public.caixas c
    WHERE c.id = caixa_id
      AND c.empresa_id = vendas.empresa_id
      AND c.filial_id = vendas.filial_id
      AND c.fechado_em IS NULL
  )
);
CREATE POLICY vincular ON public.vendas FOR UPDATE TO korus_runtime USING (
  estado = 'EM_ANDAMENTO' AND (
    vendedor_id = (SELECT nullif(current_setting('app.current_usuario_id',true),'')::uuid)
    OR (SELECT current_setting('app.current_perfil',true)) = 'ADMINISTRADOR'
  )
) WITH CHECK (estado = 'EM_ANDAMENTO' AND cliente_id IS NOT NULL);
CREATE POLICY registrar ON public.chaves_vendas FOR INSERT TO korus_runtime WITH CHECK (
  ator_usuario_id = (SELECT nullif(current_setting('app.current_usuario_id',true),'')::uuid)
  AND EXISTS (
    SELECT 1 FROM public.vendas v
    WHERE v.id = venda_id
      AND v.empresa_id = chaves_vendas.empresa_id
      AND v.filial_id = chaves_vendas.filial_id
      AND v.estado = chaves_vendas.estado
      AND v.versao = chaves_vendas.versao
      AND v.cliente_id IS NOT DISTINCT FROM chaves_vendas.cliente_id
      AND v.expira_em IS NOT DISTINCT FROM chaves_vendas.expira_em
      AND (
        v.vendedor_id = ator_usuario_id
        OR (SELECT current_setting('app.current_perfil',true)) = 'ADMINISTRADOR'
      )
  )
);

-- Capacidade técnica DC-05. O papel sem login recebe somente a confirmação de
-- um UUID conhecido. A #85 fornecerá a origem confiável do trabalho.
CREATE FUNCTION public.korus_venda_escopo_expiracao(p_empresa uuid, p_filial uuid, p_venda uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF nullif(current_setting('app.current_usuario_id',true),'') IS NOT NULL
    OR p_empresa IS DISTINCT FROM nullif(current_setting('korus.expiracao_empresa',true),'')::uuid
    OR p_filial IS DISTINCT FROM nullif(current_setting('korus.expiracao_filial',true),'')::uuid
    OR p_venda IS DISTINCT FROM nullif(current_setting('korus.expiracao_venda',true),'')::uuid THEN
    RETURN false;
  END IF;
  PERFORM 1 FROM public.empresas e JOIN public.filiais f ON f.empresa_id = e.id
    JOIN public.vendas v ON v.empresa_id=e.id AND v.filial_id=f.id AND v.id=p_venda
      AND v.estado IN ('EM_ANDAMENTO','AGUARDANDO_APROVACAO_DESCONTO')
    WHERE e.id = p_empresa AND f.id = p_filial AND e.status = 'ATIVA' AND f.ativa
    FOR SHARE OF e, f;
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.korus_venda_escopo_expiracao(uuid,uuid,uuid) FROM PUBLIC, korus_runtime;

CREATE POLICY validar_expiracao ON public.vendas FOR SELECT TO korus_vendas_expiracao USING (
  id = nullif(current_setting('korus.expiracao_venda',true),'')::uuid
  AND empresa_id = nullif(current_setting('korus.expiracao_empresa',true),'')::uuid
  AND filial_id = nullif(current_setting('korus.expiracao_filial',true),'')::uuid
  AND estado IN ('EM_ANDAMENTO','AGUARDANDO_APROVACAO_DESCONTO')
  AND public.korus_venda_escopo_expiracao(empresa_id, filial_id, id)
);

CREATE FUNCTION public.korus_validar_venda_expiracao(p_empresa uuid, p_filial uuid, p_venda uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF current_user <> 'korus_vendas_expiracao' OR p_empresa IS NULL OR p_filial IS NULL OR p_venda IS NULL
     OR nullif(current_setting('app.current_usuario_id',true),'') IS NOT NULL THEN
    RETURN false;
  END IF;
  PERFORM set_config('korus.expiracao_empresa',p_empresa::text,true),
          set_config('korus.expiracao_filial',p_filial::text,true),
          set_config('korus.expiracao_venda',p_venda::text,true);
  RETURN EXISTS (SELECT 1 FROM public.vendas WHERE id = p_venda);
END $$;
REVOKE ALL ON FUNCTION public.korus_validar_venda_expiracao(uuid,uuid,uuid) FROM PUBLIC, korus_runtime;
GRANT SELECT (id) ON public.vendas TO korus_vendas_expiracao;
GRANT EXECUTE ON FUNCTION public.korus_venda_escopo_expiracao(uuid,uuid,uuid),
  public.korus_validar_venda_expiracao(uuid,uuid,uuid) TO korus_vendas_expiracao;

COMMIT;
