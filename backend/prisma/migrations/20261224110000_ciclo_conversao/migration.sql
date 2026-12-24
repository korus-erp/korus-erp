BEGIN;

-- A leitura, inclusive consolidada, herda o escopo RLS da proposta.
-- A confirmação continua exclusiva da filial selecionada.
ALTER POLICY escopo ON public.conversoes_orcamento USING (
  EXISTS (SELECT 1 FROM public.orcamentos o
    WHERE o.id = conversoes_orcamento.orcamento_id
      AND o.empresa_id = conversoes_orcamento.empresa_id
      AND o.filial_id = conversoes_orcamento.filial_id)
) WITH CHECK (
  empresa_id = (SELECT nullif(current_setting('app.current_empresa_id',true),'')::uuid)
  AND filial_id = (SELECT nullif(current_setting('app.current_filial_id',true),'')::uuid)
  AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
  AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
  AND (SELECT public.korus_authorization_contexto_atual_valido())
);

-- O evento auditado de Vendas e a transição do vínculo compartilham o commit,
-- inclusive no processador técnico sem sessão. Nenhum papel ganha UPDATE.
CREATE FUNCTION public.korus_encerrar_conversao() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE public.conversoes_orcamento
     SET estado = CASE WHEN NEW.estado = 'CONCLUIDA' THEN 'CONCLUIDA' ELSE 'ENCERRADA' END
   WHERE venda_id = NEW.id AND empresa_id = NEW.empresa_id
     AND filial_id = NEW.filial_id AND estado = 'ATIVA';
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_encerrar_conversao() FROM PUBLIC, korus_runtime;
CREATE TRIGGER encerrar_conversao AFTER UPDATE OF estado ON public.vendas
  FOR EACH ROW WHEN (OLD.estado IN ('EM_ANDAMENTO','AGUARDANDO_APROVACAO_DESCONTO')
    AND NEW.estado IN ('CONCLUIDA','CANCELADA','EXPIRADA'))
  EXECUTE FUNCTION public.korus_encerrar_conversao();

COMMIT;
