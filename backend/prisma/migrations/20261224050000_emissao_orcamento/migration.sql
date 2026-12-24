BEGIN;

CREATE TABLE public.versoes_orcamento (
  orcamento_id UUID NOT NULL,
  empresa_id UUID NOT NULL,
  filial_id UUID NOT NULL,
  versao INTEGER NOT NULL CHECK (versao > 0),
  comercial INTEGER NOT NULL CHECK (comercial > 0),
  autor_id UUID NOT NULL,
  chave UUID NOT NULL,
  hash CHAR(64) NOT NULL,
  transacao xid8 NOT NULL DEFAULT pg_current_xact_id(),
  emitido_em TIMESTAMPTZ(3) NOT NULL,
  validade_ate TIMESTAMPTZ(3) NOT NULL,
  vendedor TEXT NOT NULL,
  responsavel TEXT NOT NULL,
  empresa TEXT NOT NULL,
  filial TEXT NOT NULL,
  cnpj CHAR(14) NOT NULL,
  endereco TEXT NOT NULL,
  contato TEXT NOT NULL,
  cliente_nome TEXT,
  documento_mascarado TEXT,
  condicoes TEXT NOT NULL,
  frete NUMERIC(11,2) NOT NULL CHECK (frete BETWEEN 0 AND 999999999.99),
  subtotal NUMERIC(30,2) NOT NULL CHECK (subtotal >= 0 AND subtotal <> 'NaN'),
  total NUMERIC(30,2) NOT NULL CHECK (total = subtotal + frete),
  observacoes VARCHAR(2000),
  CHECK ((validade_ate AT TIME ZONE 'America/Sao_Paulo')::date -
         (emitido_em AT TIME ZONE 'America/Sao_Paulo')::date BETWEEN 0 AND 90),
  CHECK ((validade_ate AT TIME ZONE 'America/Sao_Paulo')::time = time '23:59:59.999'),
  PRIMARY KEY (orcamento_id, comercial, empresa_id, filial_id),
  UNIQUE (orcamento_id, versao),
  CONSTRAINT versoes_orcamento_comando UNIQUE (empresa_id, filial_id, autor_id, chave),
  CONSTRAINT versoes_orcamento_edicao_fk FOREIGN KEY (orcamento_id, versao, empresa_id, filial_id)
    REFERENCES public.edicoes_orcamento(orcamento_id, versao, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (autor_id, empresa_id) REFERENCES public.usuarios(id, empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE public.itens_versao_orcamento (
  orcamento_id UUID NOT NULL,
  empresa_id UUID NOT NULL,
  filial_id UUID NOT NULL,
  comercial INTEGER NOT NULL,
  produto_id UUID NOT NULL,
  posicao INTEGER NOT NULL CHECK (posicao BETWEEN 1 AND 200),
  nome TEXT NOT NULL,
  atributos TEXT[] NOT NULL,
  quantidade INTEGER NOT NULL CHECK (quantidade > 0),
  preco_unitario NUMERIC(11,2) NOT NULL CHECK (preco_unitario BETWEEN 0 AND 999999999.99),
  capturado_em TIMESTAMPTZ(3) NOT NULL,
  autorizado_ate TIMESTAMPTZ(3) NOT NULL,
  origem TEXT NOT NULL CHECK (origem IN ('VIGENTE','ANTERIOR')),
  total NUMERIC(30,2) NOT NULL CHECK (total = quantidade * preco_unitario),
  PRIMARY KEY (orcamento_id, comercial, produto_id),
  UNIQUE (orcamento_id, comercial, posicao),
  CONSTRAINT itens_versao_fk FOREIGN KEY (orcamento_id, comercial, empresa_id, filial_id)
    REFERENCES public.versoes_orcamento(orcamento_id, comercial, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT itens_versao_produto_fk FOREIGN KEY (produto_id, empresa_id, filial_id)
    REFERENCES public.produtos(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

DO $$
DECLARE tabela TEXT;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['versoes_orcamento','itens_versao_orcamento'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tabela);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tabela);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, korus_runtime', tabela);
    EXECUTE format('CREATE POLICY migrator ON public.%I TO korus_migrator USING (true) WITH CHECK (true)', tabela);
    EXECUTE format($policy$
      CREATE POLICY escopo ON public.%I AS RESTRICTIVE TO korus_runtime USING (
        empresa_id = (SELECT nullif(current_setting('app.current_empresa_id',true),'')::uuid)
        AND filial_id = (SELECT nullif(current_setting('app.current_filial_id',true),'')::uuid)
        AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
        AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
        AND (SELECT public.korus_authorization_contexto_atual_valido())
      )$policy$, tabela);
    EXECUTE format('CREATE POLICY leitura ON public.%I FOR SELECT TO korus_runtime USING (true)', tabela);
    EXECUTE format('GRANT SELECT, INSERT ON public.%I TO korus_runtime', tabela);
  END LOOP;
END $$;

CREATE POLICY emitir ON public.versoes_orcamento FOR INSERT TO korus_runtime WITH CHECK (
  transacao = pg_current_xact_id() AND autor_id = nullif(current_setting('app.current_usuario_id',true),'')::uuid);
CREATE POLICY incluir ON public.itens_versao_orcamento FOR INSERT TO korus_runtime WITH CHECK (
  EXISTS (SELECT 1 FROM public.versoes_orcamento v WHERE v.orcamento_id = itens_versao_orcamento.orcamento_id
    AND v.transacao = pg_current_xact_id()
    AND v.comercial = itens_versao_orcamento.comercial AND v.validade_ate = itens_versao_orcamento.autorizado_ate
    AND v.autor_id = nullif(current_setting('app.current_usuario_id',true),'')::uuid));

CREATE FUNCTION public.korus_orcamento_emissor()
RETURNS TABLE (empresa TEXT, filial TEXT, cnpj TEXT, endereco TEXT, contato TEXT, responsavel TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT e.nome_fantasia, f.nome, f.cnpj::text, f.endereco, f.contato, u.nome
  FROM public.empresas e JOIN public.filiais f ON f.empresa_id = e.id
    JOIN public.usuarios u ON u.empresa_id = e.id
  WHERE e.id = nullif(current_setting('app.current_empresa_id',true),'')::uuid
    AND f.id = nullif(current_setting('app.current_filial_id',true),'')::uuid
    AND u.id = nullif(current_setting('app.current_usuario_id',true),'')::uuid
    AND current_setting('app.current_access',true) = 'READ_WRITE'
    AND public.korus_authorization_contexto_atual_valido()
$$;
REVOKE ALL ON FUNCTION public.korus_orcamento_emissor() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_orcamento_emissor() TO korus_runtime;
COMMIT;
