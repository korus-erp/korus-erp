BEGIN;

ALTER TABLE public.edicoes_orcamento ADD COLUMN justificativa_cancelamento VARCHAR(500)
  CHECK (justificativa_cancelamento IS NULL OR (
    justificativa_descarte IS NULL AND versao > 1 AND length(btrim(justificativa_cancelamento)) > 0
  ));

-- O DEFAULT vale apenas para novas edições. As anteriores ficam intactas.
ALTER TABLE public.edicoes_orcamento ADD COLUMN transacao xid8;
ALTER TABLE public.edicoes_orcamento ALTER COLUMN transacao SET DEFAULT pg_current_xact_id();

CREATE UNIQUE INDEX cancelamento_unico_orcamento ON public.edicoes_orcamento (orcamento_id)
  WHERE justificativa_cancelamento IS NOT NULL;

CREATE POLICY cancelar ON public.edicoes_orcamento AS RESTRICTIVE FOR INSERT TO korus_runtime
  WITH CHECK (justificativa_cancelamento IS NULL OR (transacao = pg_current_xact_id() AND (
    current_setting('app.current_perfil', true) = 'ADMINISTRADOR' OR
    EXISTS (SELECT 1 FROM public.orcamentos o WHERE o.id = edicoes_orcamento.orcamento_id
      AND o.vendedor_id = nullif(current_setting('app.current_usuario_id',true),'')::uuid))));

-- A política de leitura aplica o mesmo escopo de empresa e filial.
CREATE FUNCTION public.korus_orcamento_aberto(proposta UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.edicoes_orcamento e
    WHERE e.orcamento_id = proposta AND e.justificativa_cancelamento IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION public.korus_orcamento_aberto FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_orcamento_aberto TO korus_runtime;
CREATE POLICY aberto ON public.edicoes_orcamento AS RESTRICTIVE FOR INSERT TO korus_runtime
  WITH CHECK (public.korus_orcamento_aberto(orcamento_id));
CREATE POLICY aberto ON public.versoes_orcamento AS RESTRICTIVE FOR INSERT TO korus_runtime
  WITH CHECK (public.korus_orcamento_aberto(orcamento_id));

-- Após o encerramento, somente os itens da própria edição de cancelamento
-- podem ser inseridos, e apenas enquanto a mesma transação está aberta.
CREATE POLICY fechado ON public.itens_orcamento AS RESTRICTIVE FOR INSERT TO korus_runtime
  WITH CHECK (public.korus_orcamento_aberto(orcamento_id) OR EXISTS (
    SELECT 1 FROM public.edicoes_orcamento e
    WHERE e.orcamento_id = itens_orcamento.orcamento_id
      AND e.versao = itens_orcamento.versao
      AND e.justificativa_cancelamento IS NOT NULL
      AND e.transacao = pg_current_xact_id()
  ));

COMMIT;
