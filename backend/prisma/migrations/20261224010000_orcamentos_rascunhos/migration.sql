BEGIN;

CREATE OR REPLACE FUNCTION public.korus_modulos_dependencias()
RETURNS TABLE (codigo TEXT, requisito TEXT)
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  VALUES ('ESTOQUE', 'CATALOGO'),
         ('VENDAS_CAIXA', 'CATALOGO'),
         ('VENDAS_CAIXA', 'ESTOQUE'),
         ('ORDENS_SERVICO', 'CLIENTES'),
         ('ORDENS_SERVICO', 'ESTOQUE'),
         ('ORDENS_SERVICO', 'VENDAS_CAIXA'),
         ('ORCAMENTOS', 'CATALOGO')
$$;

CREATE TABLE public.orcamentos (
  id UUID PRIMARY KEY,
  empresa_id UUID NOT NULL,
  filial_id UUID NOT NULL,
  vendedor_id UUID NOT NULL,
  numero BIGINT NOT NULL CHECK (numero > 0),
  criado_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (empresa_id, numero),
  UNIQUE (id, empresa_id, filial_id),
  FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (vendedor_id, empresa_id) REFERENCES public.usuarios(id, empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX orcamentos_empresa_id_filial_id_criado_em_id_idx
  ON public.orcamentos(empresa_id, filial_id, criado_em, id);

CREATE TABLE public.edicoes_orcamento (
  orcamento_id UUID NOT NULL,
  empresa_id UUID NOT NULL,
  filial_id UUID NOT NULL,
  autor_id UUID NOT NULL,
  versao INTEGER NOT NULL CHECK (versao > 0),
  chave UUID NOT NULL,
  hash CHAR(64) NOT NULL,
  salva_em TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  frete NUMERIC(11,2) NOT NULL CHECK (frete BETWEEN 0 AND 999999999.99),
  subtotal NUMERIC(30,2) NOT NULL CHECK (subtotal >= 0 AND subtotal <> 'NaN'),
  total NUMERIC(30,2) NOT NULL CHECK (total = subtotal + frete),
  observacoes VARCHAR(2000),
  PRIMARY KEY (orcamento_id, versao, empresa_id, filial_id),
  CONSTRAINT edicoes_orcamento_comando UNIQUE (empresa_id, filial_id, autor_id, chave),
  FOREIGN KEY (orcamento_id, empresa_id, filial_id) REFERENCES public.orcamentos(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (autor_id, empresa_id) REFERENCES public.usuarios(id, empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE public.itens_orcamento (
  orcamento_id UUID NOT NULL,
  empresa_id UUID NOT NULL,
  filial_id UUID NOT NULL,
  versao INTEGER NOT NULL,
  produto_id UUID NOT NULL,
  posicao INTEGER NOT NULL CHECK (posicao BETWEEN 1 AND 200),
  nome TEXT NOT NULL,
  quantidade INTEGER NOT NULL CHECK (quantidade > 0),
  preco_unitario NUMERIC(11,2) NOT NULL CHECK (preco_unitario BETWEEN 0 AND 999999999.99),
  capturado_em TIMESTAMPTZ(3) NOT NULL,
  total NUMERIC(30,2) NOT NULL CHECK (total = quantidade * preco_unitario),
  PRIMARY KEY (orcamento_id, versao, produto_id),
  UNIQUE (orcamento_id, versao, posicao),
  CONSTRAINT itens_orcamento_edicao_fk FOREIGN KEY (orcamento_id, versao, empresa_id, filial_id)
    REFERENCES public.edicoes_orcamento(orcamento_id, versao, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (produto_id, empresa_id, filial_id) REFERENCES public.produtos(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

DO $$
DECLARE tabela TEXT;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['orcamentos','edicoes_orcamento','itens_orcamento'] LOOP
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

CREATE POLICY criar ON public.orcamentos FOR INSERT TO korus_runtime WITH CHECK (
  vendedor_id = nullif(current_setting('app.current_usuario_id',true),'')::uuid);
CREATE POLICY salvar ON public.edicoes_orcamento FOR INSERT TO korus_runtime WITH CHECK (
  autor_id = nullif(current_setting('app.current_usuario_id',true),'')::uuid);
CREATE POLICY incluir ON public.itens_orcamento FOR INSERT TO korus_runtime WITH CHECK (
  EXISTS (SELECT 1 FROM public.edicoes_orcamento e WHERE e.orcamento_id = itens_orcamento.orcamento_id
    AND e.versao = itens_orcamento.versao AND e.autor_id = nullif(current_setting('app.current_usuario_id',true),'')::uuid));

-- Os cabeçalhos são permanentes. Serializar a alocação até o commit, inclusive entre filiais.
CREATE FUNCTION public.korus_orcamento_proximo_numero() RETURNS BIGINT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE empresa UUID := nullif(current_setting('app.current_empresa_id',true),'')::uuid;
BEGIN
  IF current_setting('app.current_access',true) IS DISTINCT FROM 'READ_WRITE'
     OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
    RAISE EXCEPTION 'Contexto inválido' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(empresa::text, 160));
  RETURN (SELECT coalesce(max(numero),0)+1 FROM public.orcamentos WHERE empresa_id = empresa);
END $$;

CREATE FUNCTION public.korus_orcamentos_vendedores(ids UUID[])
RETURNS TABLE (id UUID, nome TEXT) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
  SELECT u.id, u.nome::text FROM public.usuarios u
  WHERE u.id = ANY(ids) AND current_setting('app.current_access',true) = 'READ_WRITE'
    AND public.korus_authorization_contexto_atual_valido()
    AND u.empresa_id = nullif(current_setting('app.current_empresa_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM public.orcamentos o WHERE o.empresa_id = u.empresa_id
      AND o.filial_id = nullif(current_setting('app.current_filial_id',true),'')::uuid AND o.vendedor_id = u.id)
$$;
REVOKE ALL ON FUNCTION public.korus_orcamento_proximo_numero(), public.korus_orcamentos_vendedores(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_orcamento_proximo_numero(), public.korus_orcamentos_vendedores(UUID[]) TO korus_runtime;

UPDATE public.modulos_catalogo SET disponivel = true WHERE codigo = 'ORCAMENTOS';
COMMIT;
