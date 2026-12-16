BEGIN;

-- Os cadastros antigos conservam seus IDs e documentos.
ALTER TABLE public.clientes
  ALTER COLUMN cpf DROP NOT NULL,
  ADD COLUMN cnpj char(14),
  ADD CONSTRAINT clientes_empresa_id_cnpj_key UNIQUE (empresa_id, cnpj),
  ADD CONSTRAINT clientes_documento_chk CHECK (
    num_nonnulls(cpf, cnpj) = 1 AND (cnpj IS NULL OR cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$')
  );

CREATE OR REPLACE FUNCTION public.korus_clientes_apenas_complementar()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.empresa_id IS DISTINCT FROM OLD.empresa_id
     OR NEW.cpf IS DISTINCT FROM OLD.cpf
     OR NEW.cnpj IS DISTINCT FROM OLD.cnpj
     OR (OLD.nome IS NOT NULL AND NEW.nome IS DISTINCT FROM OLD.nome)
     OR (OLD.telefone IS NOT NULL AND NEW.telefone IS DISTINCT FROM OLD.telefone) THEN
    RAISE EXCEPTION 'Dados cadastrais existentes do cliente não podem ser sobrescritos.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

ALTER TABLE public.vendas DROP CONSTRAINT vendas_conclusao_cliente_chk;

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
    OR (acao='CANCELAR_VENDA' AND estado='CANCELADA' AND versao>1)
  );

COMMIT;
