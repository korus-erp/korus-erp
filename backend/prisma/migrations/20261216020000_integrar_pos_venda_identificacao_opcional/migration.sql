BEGIN;

-- Combina os recibos de pós-venda com a identificação opcional de VND-04.
ALTER TABLE public.chaves_vendas DROP CONSTRAINT chaves_vendas_acao_chk,
  ADD CONSTRAINT chaves_vendas_acao_chk CHECK (
    (acao='INICIAR_VENDA' AND estado='EM_ANDAMENTO' AND versao=1 AND cliente_id IS NULL AND expira_em IS NULL)
    OR (acao='VINCULAR_CLIENTE' AND estado='EM_ANDAMENTO' AND versao>1)
    OR (acao IN ('INCLUIR_ITEM','ALTERAR_ITEM','REMOVER_ITEM','AJUSTAR_VENDA','APROVAR_AJUSTE','REJEITAR_AJUSTE')
        AND versao>1 AND estado='EM_ANDAMENTO' AND expira_em IS NOT NULL AND resultado IS NOT NULL)
    OR (acao='SOLICITAR_APROVACAO' AND versao>1 AND estado='AGUARDANDO_APROVACAO_DESCONTO'
        AND expira_em IS NOT NULL AND resultado IS NOT NULL)
    OR (acao='CONCLUIR_VENDA' AND estado='CONCLUIDA' AND versao>1
        AND expira_em IS NOT NULL AND resultado IS NOT NULL)
    OR (versao>1 AND resultado IS NOT NULL AND expira_em IS NOT NULL AND (
      (acao='CANCELAR_CONCLUIDA' AND estado='CANCELADA')
      OR (acao='DEVOLVER_VENDA' AND estado IN ('DEVOLVIDA_PARCIAL','DEVOLVIDA_INTEGRAL'))
      OR (acao='INSPECIONAR_VENDA' AND estado IN ('DEVOLVIDA_PARCIAL','DEVOLVIDA_INTEGRAL','CANCELADA'))))
    OR (acao='CANCELAR_VENDA' AND estado='CANCELADA' AND versao>1)
  );

COMMIT;
