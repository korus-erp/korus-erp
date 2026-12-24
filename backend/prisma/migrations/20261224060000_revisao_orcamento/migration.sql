BEGIN;

-- A última edição técnica posterior à emissão indica revisão, exceto no descarte.
ALTER TABLE public.edicoes_orcamento ADD COLUMN justificativa_descarte VARCHAR(500)
  CHECK (length(btrim(justificativa_descarte)) > 0);

-- Consultar a versão anterior com o mesmo papel e RLS de leitura. A função
-- evita uma subconsulta recursiva na própria política de inclusão.
CREATE FUNCTION public.korus_orcamento_preco_anterior(
  proposta UUID, versao_anterior INTEGER, produto UUID, preco NUMERIC,
  captura TIMESTAMPTZ, prazo TIMESTAMPTZ
) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.itens_versao_orcamento i
    WHERE i.orcamento_id = proposta AND i.comercial = versao_anterior
      AND i.produto_id = produto AND i.preco_unitario = preco
      AND i.capturado_em = captura AND i.autorizado_ate = prazo)
$$;
REVOKE ALL ON FUNCTION public.korus_orcamento_preco_anterior FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_orcamento_preco_anterior TO korus_runtime;

-- A validade de uma revisão pode terminar antes da autorização original.
ALTER POLICY incluir ON public.itens_versao_orcamento WITH CHECK (
  EXISTS (SELECT 1 FROM public.versoes_orcamento v WHERE v.orcamento_id = itens_versao_orcamento.orcamento_id
    AND v.transacao = pg_current_xact_id()
    AND v.comercial = itens_versao_orcamento.comercial
    AND (v.validade_ate = itens_versao_orcamento.autorizado_ate OR (
      itens_versao_orcamento.origem = 'ANTERIOR' AND v.validade_ate < itens_versao_orcamento.autorizado_ate
      AND public.korus_orcamento_preco_anterior(
        v.orcamento_id, v.comercial - 1, itens_versao_orcamento.produto_id,
        itens_versao_orcamento.preco_unitario, itens_versao_orcamento.capturado_em,
        itens_versao_orcamento.autorizado_ate)))
    AND v.autor_id = nullif(current_setting('app.current_usuario_id',true),'')::uuid));

COMMIT;
