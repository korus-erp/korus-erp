BEGIN;

-- A tentativa também é o recibo imutável da abertura. O encerramento cabe ao ciclo de B03.
CREATE TABLE public.conversoes_orcamento (
  venda_id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL,
  filial_id uuid NOT NULL,
  orcamento_id uuid NOT NULL,
  comercial integer NOT NULL,
  conversor_id uuid NOT NULL,
  chave uuid NOT NULL,
  hash char(64) NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  criada_em timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  transacao xid8 NOT NULL DEFAULT pg_current_xact_id(),
  estado text NOT NULL DEFAULT 'ATIVA' CHECK (estado IN ('ATIVA','ENCERRADA','CONCLUIDA')),
  UNIQUE (venda_id, empresa_id, filial_id),
  UNIQUE (empresa_id, filial_id, conversor_id, chave),
  UNIQUE (venda_id, empresa_id, filial_id, orcamento_id, comercial),
  FOREIGN KEY (venda_id, empresa_id, filial_id) REFERENCES public.vendas(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (conversor_id, empresa_id) REFERENCES public.usuarios(id, empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (orcamento_id, comercial, empresa_id, filial_id)
    REFERENCES public.versoes_orcamento(orcamento_id, comercial, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX conversao_unica_orcamento ON public.conversoes_orcamento(orcamento_id)
  WHERE estado IN ('ATIVA','CONCLUIDA');

CREATE TABLE public.origens_itens_venda (
  item_id uuid PRIMARY KEY,
  venda_id uuid NOT NULL,
  empresa_id uuid NOT NULL,
  filial_id uuid NOT NULL,
  orcamento_id uuid NOT NULL,
  comercial integer NOT NULL,
  produto_id uuid NOT NULL,
  preco_catalogo numeric(11,2) NOT NULL CHECK (preco_catalogo BETWEEN 0 AND 999999999.99),
  CONSTRAINT origem_item_escopo UNIQUE (item_id, empresa_id, filial_id, venda_id, produto_id),
  FOREIGN KEY (item_id, empresa_id, filial_id, venda_id, produto_id)
    REFERENCES public.itens_venda(id, empresa_id, filial_id, venda_id, produto_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (venda_id, empresa_id, filial_id, orcamento_id, comercial)
    REFERENCES public.conversoes_orcamento(venda_id, empresa_id, filial_id, orcamento_id, comercial) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (orcamento_id, comercial, produto_id)
    REFERENCES public.itens_versao_orcamento(orcamento_id, comercial, produto_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX origens_itens_venda_venda_id_idx ON public.origens_itens_venda(venda_id);

DO $$
DECLARE tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['conversoes_orcamento','origens_itens_venda'] LOOP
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
    EXECUTE format('GRANT SELECT ON public.%I TO korus_runtime', tabela);
  END LOOP;
END $$;

GRANT INSERT (venda_id, empresa_id, filial_id, orcamento_id, comercial, conversor_id, chave, hash)
  ON public.conversoes_orcamento TO korus_runtime;
GRANT INSERT ON public.origens_itens_venda TO korus_runtime;
CREATE POLICY confirmar ON public.conversoes_orcamento FOR INSERT TO korus_runtime WITH CHECK (
  conversor_id = nullif(current_setting('app.current_usuario_id',true),'')::uuid
  AND EXISTS (SELECT FROM public.vendas v WHERE v.id = conversoes_orcamento.venda_id
    AND v.vendedor_id = conversor_id AND v.estado = 'EM_ANDAMENTO' AND v.expira_em IS NOT NULL)
);
CREATE POLICY vincular ON public.origens_itens_venda FOR INSERT TO korus_runtime WITH CHECK (
  EXISTS (
    SELECT FROM public.conversoes_orcamento c
    JOIN public.itens_venda i ON i.venda_id = c.venda_id
    JOIN public.itens_versao_orcamento o ON o.orcamento_id = c.orcamento_id AND o.comercial = c.comercial
      AND o.produto_id = i.produto_id AND o.preco_unitario = i.preco_unitario
    JOIN public.produtos p ON p.id = i.produto_id
    WHERE c.transacao = pg_current_xact_id() AND i.id = origens_itens_venda.item_id
      AND p.preco_venda = origens_itens_venda.preco_catalogo
  )
);
COMMIT;
