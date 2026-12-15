BEGIN;

-- O cabeçalho comercial contém o cálculo exato, a revisão de política e a decisão.
ALTER TABLE public.vendas
  ADD COLUMN concluida_por uuid,
  ADD COLUMN comercial jsonb,
  ADD COLUMN dinheiro_recebido numeric(13,2),
  ADD COLUMN troco numeric(13,2),
  ADD CONSTRAINT venda_caixa_escopo UNIQUE(id,empresa_id,filial_id,caixa_id),
  ADD FOREIGN KEY (concluida_por,empresa_id) REFERENCES public.usuarios(id,empresa_id),
  ADD CONSTRAINT venda_final_chk CHECK (
    (estado <> 'CONCLUIDA' AND num_nonnulls(concluida_por,concluida_em,comercial,dinheiro_recebido,troco)=0)
    OR (estado='CONCLUIDA' AND num_nonnulls(concluida_por,concluida_em,comercial,dinheiro_recebido,troco,expira_em)=6
      AND concluida_em < expira_em AND NOT ajuste_rejeitado AND dinheiro_recebido <> 'NaN'
      AND troco BETWEEN 0 AND dinheiro_recebido AND jsonb_typeof(comercial)='object'
      AND comercial ?& ARRAY['subtotal','totalLiquido','valorMonetario','ajuste','politica','aprovacaoId',
        'versaoComercial','exigeAprovacao','limite','limiteMonetario','elegivelComercialmente','estadoAprovacao','ajusteRejeitado'])
  );
GRANT UPDATE(concluida_por,concluida_em,comercial,dinheiro_recebido,troco) ON public.vendas TO korus_runtime;
ALTER POLICY editar ON public.vendas WITH CHECK (
  estado IN ('EM_ANDAMENTO','AGUARDANDO_APROVACAO_DESCONTO','CANCELADA')
  OR (estado='CONCLUIDA' AND concluida_por=nullif(current_setting('app.current_usuario_id',true),'')::uuid)
);
ALTER TABLE public.chaves_vendas DROP CONSTRAINT chaves_vendas_acao_chk,
  ADD CONSTRAINT chaves_vendas_acao_chk CHECK (
    (acao='INICIAR_VENDA' AND estado='EM_ANDAMENTO' AND versao=1 AND cliente_id IS NULL AND expira_em IS NULL)
    OR (acao='VINCULAR_CLIENTE' AND estado='EM_ANDAMENTO' AND versao>1 AND cliente_id IS NOT NULL)
    OR (acao IN ('INCLUIR_ITEM','ALTERAR_ITEM','REMOVER_ITEM','AJUSTAR_VENDA','APROVAR_AJUSTE','REJEITAR_AJUSTE')
        AND versao>1 AND estado='EM_ANDAMENTO' AND expira_em IS NOT NULL AND resultado IS NOT NULL)
    OR (acao='SOLICITAR_APROVACAO' AND versao>1 AND estado='AGUARDANDO_APROVACAO_DESCONTO'
        AND expira_em IS NOT NULL AND resultado IS NOT NULL)
    OR (acao='CONCLUIR_VENDA' AND estado='CONCLUIDA' AND versao>1
        AND cliente_id IS NOT NULL AND expira_em IS NOT NULL AND resultado IS NOT NULL)
    OR (acao='CANCELAR_VENDA' AND estado='CANCELADA' AND versao>1)
  );

ALTER TABLE public.itens_venda ADD COLUMN ajuste_rateado numeric(30,2), ADD COLUMN liquido numeric(30,2),
  ADD CHECK ((ajuste_rateado IS NULL AND liquido IS NULL) OR
    (num_nonnulls(ajuste_rateado,liquido)=2 AND removido_em IS NULL
      AND ajuste_rateado BETWEEN 0 AND preco_unitario*quantidade AND liquido BETWEEN 0 AND 2*preco_unitario*quantidade));
ALTER TABLE public.itens_venda_unidades ADD COLUMN liquido numeric(30,2),
  ADD CHECK (liquido >= 0 AND liquido <> 'NaN');
GRANT UPDATE(ajuste_rateado,liquido) ON public.itens_venda TO korus_runtime;
GRANT UPDATE(liquido) ON public.itens_venda_unidades TO korus_runtime;
CREATE POLICY alocar ON public.itens_venda_unidades FOR UPDATE TO korus_runtime
  USING (liquido IS NULL AND EXISTS (SELECT FROM public.itens_venda i WHERE i.id=item_id
    AND public.korus_carrinho_editavel(i.venda_id)))
  WITH CHECK (liquido IS NOT NULL);

ALTER TABLE public.movimentos_estoque
  ADD COLUMN venda_id uuid, ADD COLUMN item_venda_id uuid UNIQUE,
  ADD FOREIGN KEY (item_venda_id,empresa_id,filial_id,venda_id,produto_id,local_id)
    REFERENCES public.itens_venda(id,empresa_id,filial_id,venda_id,produto_id,local_id),
  DROP CONSTRAINT movimentos_estoque_tipo_sentido_check,
  ADD CONSTRAINT movimentos_estoque_tipo_sentido_check CHECK (
    (venda_id IS NULL AND item_venda_id IS NULL AND (
      (tipo IN ('ENTRADA','AJUSTE') AND sentido='AUMENTO' AND disponivel_posterior=disponivel_anterior+quantidade)
      OR (tipo IN ('SAIDA','AJUSTE') AND sentido='REDUCAO' AND disponivel_posterior=disponivel_anterior-quantidade)))
    OR (venda_id IS NOT NULL AND item_venda_id IS NOT NULL AND local_id IS NOT NULL
      AND classificacao='PROPRIO_LOJA' AND tipo='SAIDA' AND sentido='REDUCAO'
      AND operacao_vinculada_id IS NULL AND disponivel_anterior=disponivel_posterior)
  );
CREATE POLICY baixa_venda ON public.movimentos_estoque AS RESTRICTIVE FOR INSERT TO korus_runtime
  WITH CHECK (venda_id IS NULL OR public.korus_carrinho_editavel(venda_id));

ALTER POLICY liberar ON public.reservas_venda WITH CHECK (
  estado IN ('ATIVA','LIBERADA','CONSUMIDA') AND public.korus_carrinho_editavel(venda_id)
);
CREATE OR REPLACE FUNCTION public.korus_saldo_reserva() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE delta integer;
BEGIN
  delta := CASE WHEN NEW.estado='ATIVA' THEN NEW.quantidade ELSE 0 END;
  IF TG_OP='UPDATE' THEN
    IF OLD.estado<>'ATIVA' OR NEW.quantidade>OLD.quantidade
      OR (NEW.estado='CONSUMIDA' AND NEW.quantidade<>OLD.quantidade) THEN
      RAISE EXCEPTION 'Transição de reserva inválida' USING ERRCODE='23514';
    END IF;
    delta := delta - OLD.quantidade;
  END IF;
  IF NEW.estado='CONSUMIDA' THEN
    IF TG_OP<>'UPDATE' OR NEW.resolvida_em>=NEW.expira_em THEN
      RAISE EXCEPTION 'Consumo inválido' USING ERRCODE='23514';
    END IF;
    UPDATE public.saldos_locais SET quantidade=quantidade+delta
      WHERE empresa_id=NEW.empresa_id AND filial_id=NEW.filial_id AND produto_id=NEW.produto_id
        AND local_id=NEW.local_id AND quantidade>=-delta;
    IF NOT FOUND THEN RAISE EXCEPTION 'Físico insuficiente' USING ERRCODE='23514'; END IF;
  END IF;
  IF delta<>0 THEN
    UPDATE public.saldos_estoque SET quantidade_reservada=quantidade_reservada+delta,
      quantidade_disponivel=quantidade_disponivel-CASE WHEN NEW.estado='CONSUMIDA' THEN 0 ELSE delta END,
      atualizado_em=clock_timestamp()
    WHERE empresa_id=NEW.empresa_id AND filial_id=NEW.filial_id AND produto_id=NEW.produto_id
      AND classificacao='PROPRIO_LOJA';
    IF NOT FOUND THEN RAISE EXCEPTION 'Saldo ausente' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;

ALTER TABLE public.caixa_movimentos ADD COLUMN venda_id uuid,
  ADD CONSTRAINT movimento_pagamento_escopo UNIQUE(id,venda_id,empresa_id,filial_id,caixa_id,meio,valor),
  DROP CONSTRAINT caixa_movimentos_tipo_campos_check,
  ADD CONSTRAINT caixa_movimentos_tipo_campos_check CHECK (
    (tipo IN ('FUNDO','SANGRIA') AND os_id IS NULL AND venda_id IS NULL AND meio='DINHEIRO' AND motivo IS NOT NULL)
    OR (tipo='PAGAMENTO_OS' AND os_id IS NOT NULL AND venda_id IS NULL AND motivo IS NULL)
    OR (tipo='PAGAMENTO_VENDA' AND venda_id IS NOT NULL AND os_id IS NULL AND motivo IS NULL)
  );

CREATE TABLE public.pagamentos_venda (
  id uuid PRIMARY KEY, empresa_id uuid NOT NULL, filial_id uuid NOT NULL, venda_id uuid NOT NULL,
  caixa_id uuid NOT NULL, ordem integer NOT NULL CHECK (ordem BETWEEN 1 AND 50),
  meio public.caixa_meio_pagamento NOT NULL, parcelas integer, confirmado_manualmente boolean NOT NULL,
  recebido numeric(11,2) NOT NULL CHECK(recebido>0 AND recebido<>'NaN'),
  liquido numeric(11,2) NOT NULL CHECK(liquido BETWEEN 0 AND recebido),
  movimento_id uuid UNIQUE,
  UNIQUE(venda_id,ordem),
  CHECK ((liquido>0)=(movimento_id IS NOT NULL)),
  CHECK ((meio='DINHEIRO' AND NOT confirmado_manualmente)
    OR (meio<>'DINHEIRO' AND confirmado_manualmente AND recebido=liquido)),
  CHECK ((meio='CARTAO_CREDITO')=(parcelas IS NOT NULL) AND (parcelas IS NULL OR parcelas BETWEEN 1 AND 99)),
  FOREIGN KEY(venda_id,empresa_id,filial_id,caixa_id) REFERENCES public.vendas(id,empresa_id,filial_id,caixa_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT pagamento_movimento_fk FOREIGN KEY(movimento_id,venda_id,empresa_id,filial_id,caixa_id,meio,liquido)
    REFERENCES public.caixa_movimentos(id,venda_id,empresa_id,filial_id,caixa_id,meio,valor)
    ON DELETE RESTRICT ON UPDATE RESTRICT
);
ALTER TABLE public.pagamentos_venda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pagamentos_venda FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.pagamentos_venda FROM PUBLIC,korus_runtime;
GRANT INSERT,SELECT ON public.pagamentos_venda TO korus_runtime;
CREATE POLICY migrator ON public.pagamentos_venda TO korus_migrator USING(true) WITH CHECK(true);
CREATE POLICY leitura ON public.pagamentos_venda FOR SELECT TO korus_runtime USING(true);
CREATE POLICY incluir ON public.pagamentos_venda FOR INSERT TO korus_runtime WITH CHECK(public.korus_carrinho_editavel(venda_id));
CREATE POLICY escopo ON public.pagamentos_venda AS RESTRICTIVE TO korus_runtime USING(false);

-- A consulta consolidada administrativa só inclui filiais ativas. WITH CHECK continua local.
DO $$
DECLARE tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['vendas','itens_venda','itens_venda_unidades','reservas_venda',
      'custos_itens_venda','chaves_vendas','pagamentos_venda'] LOOP
    EXECUTE format($p$ALTER POLICY escopo ON public.%I USING (
      empresa_id=(SELECT nullif(current_setting('app.current_empresa_id',true),'')::uuid)
      AND (SELECT public.korus_authorization_contexto_atual_valido())
      AND ((current_setting('app.current_access',true)='READ_WRITE'
        AND current_setting('app.current_perfil',true) IN ('ADMINISTRADOR','OPERACIONAL')
        AND filial_id=(SELECT nullif(current_setting('app.current_filial_id',true),'')::uuid))
        OR (current_setting('app.current_access',true)='READ_ONLY'
          AND current_setting('app.current_perfil',true)='ADMINISTRADOR'
          AND nullif(current_setting('app.current_filial_id',true),'') IS NULL
          AND filial_id IN (SELECT f.id FROM public.filiais f WHERE f.ativa
            AND f.empresa_id=(SELECT nullif(current_setting('app.current_empresa_id',true),'')::uuid))))
    ) WITH CHECK (
      empresa_id=(SELECT nullif(current_setting('app.current_empresa_id',true),'')::uuid)
      AND filial_id=(SELECT nullif(current_setting('app.current_filial_id',true),'')::uuid)
      AND current_setting('app.current_access',true)='READ_WRITE'
      AND current_setting('app.current_perfil',true) IN ('ADMINISTRADOR','OPERACIONAL')
      AND (SELECT public.korus_authorization_contexto_atual_valido())
    )$p$,tabela);
  END LOOP;
END $$;

-- Participação do operador só nos movimentos de pagamento. A validação de OS
-- permanece segregada, inclusive o teto autorizado e a auditoria no commit.
CREATE POLICY chaves_caixa_venda_select ON public.chaves_caixa FOR SELECT TO korus_runtime USING (empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id',true),'')::UUID)
 AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id',true),'')::UUID)
 AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
 AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
 AND (SELECT public.korus_authorization_contexto_atual_valido()) AND tipo = 'PAGAMENTO_VENDA');
CREATE POLICY chaves_caixa_venda_insert ON public.chaves_caixa FOR INSERT TO korus_runtime WITH CHECK (empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id',true),'')::UUID)
 AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id',true),'')::UUID)
 AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
 AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
 AND (SELECT public.korus_authorization_contexto_atual_valido()) AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id',true),'')::UUID) AND tipo = 'PAGAMENTO_VENDA');

CREATE POLICY caixa_movimentos_venda_select ON public.caixa_movimentos FOR SELECT TO korus_runtime USING (empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id',true),'')::UUID)
 AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id',true),'')::UUID)
 AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
 AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
 AND (SELECT public.korus_authorization_contexto_atual_valido()) AND tipo = 'PAGAMENTO_VENDA');
CREATE POLICY caixa_movimentos_venda_insert ON public.caixa_movimentos FOR INSERT TO korus_runtime WITH CHECK (empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id',true),'')::UUID)
 AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id',true),'')::UUID)
 AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
 AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
 AND (SELECT public.korus_authorization_contexto_atual_valido()) AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id',true),'')::UUID) AND tipo = 'PAGAMENTO_VENDA');
CREATE POLICY chaves_caixa_venda_resultado ON public.chaves_caixa FOR UPDATE TO korus_runtime
 USING (empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id',true),'')::UUID)
 AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id',true),'')::UUID)
 AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
 AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
 AND (SELECT public.korus_authorization_contexto_atual_valido()) AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id',true),'')::UUID) AND tipo = 'PAGAMENTO_VENDA') WITH CHECK (empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id',true),'')::UUID)
 AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id',true),'')::UUID)
 AND (SELECT current_setting('app.current_perfil',true)) IN ('ADMINISTRADOR','OPERACIONAL')
 AND (SELECT current_setting('app.current_access',true)) = 'READ_WRITE'
 AND (SELECT public.korus_authorization_contexto_atual_valido()) AND ator_usuario_id = (SELECT NULLIF(current_setting('app.current_usuario_id',true),'')::UUID) AND tipo = 'PAGAMENTO_VENDA');
CREATE POLICY vinculo_venda ON public.caixa_movimentos AS RESTRICTIVE FOR INSERT TO korus_runtime
  WITH CHECK (venda_id IS NULL OR public.korus_carrinho_editavel(venda_id));

CREATE OR REPLACE FUNCTION public.korus_caixa_validar_chave()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF NEW.empresa_id IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
       OR NEW.filial_id IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id', true), '')::UUID
       OR NEW.ator_usuario_id IS DISTINCT FROM NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
       OR NOT (current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
         OR (current_setting('app.current_perfil', true) = 'OPERACIONAL' AND NEW.tipo IN ('PAGAMENTO_OS','PAGAMENTO_VENDA')))
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
        RAISE EXCEPTION 'Contexto não autorizado para comando de caixa.'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.korus_caixa_validar_resultado()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF OLD.resultado IS NOT NULL
       OR NEW.resultado IS NULL
       OR jsonb_typeof(NEW.resultado) <> 'object'
       OR (to_jsonb(NEW) - 'resultado') IS DISTINCT FROM (to_jsonb(OLD) - 'resultado')
       OR NEW.empresa_id IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
       OR NEW.filial_id IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id', true), '')::UUID
       OR NEW.ator_usuario_id IS DISTINCT FROM NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
       OR NOT (current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
         OR (current_setting('app.current_perfil', true) = 'OPERACIONAL' AND NEW.tipo IN ('PAGAMENTO_OS','PAGAMENTO_VENDA')))
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
        RAISE EXCEPTION 'Resultado idempotente só pode ser gravado uma vez no comando autorizado.'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.korus_caixa_validar_movimento()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_tipo_chave public.caixa_comando_tipo;
    v_saldo_dinheiro NUMERIC(30, 2);
    v_total NUMERIC;
    v_pago NUMERIC;
BEGIN
    IF NEW.empresa_id IS DISTINCT FROM NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
       OR NEW.filial_id IS DISTINCT FROM NULLIF(current_setting('app.current_filial_id', true), '')::UUID
       OR NEW.ator_usuario_id IS DISTINCT FROM NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
       OR NOT (current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
         OR (current_setting('app.current_perfil', true) = 'OPERACIONAL' AND NEW.tipo IN ('PAGAMENTO_OS','PAGAMENTO_VENDA')))
       OR current_setting('app.current_access', true) <> 'READ_WRITE'
       OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN
        RAISE EXCEPTION 'Contexto não autorizado para movimento de caixa.'
            USING ERRCODE = '42501';
    END IF;
    IF NEW.tipo = 'PAGAMENTO_OS' THEN
        -- Ordem única: chave (no comando), OS, caixa; serializa o teto entre caixas.
        PERFORM public.korus_os_bloquear_para_recebimento(NEW.empresa_id,NEW.filial_id,NEW.os_id);
        PERFORM 1 FROM public.ordens_servico
          WHERE id = NEW.os_id AND empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id
            AND situacao IN ('AUTORIZADA','EM_EXECUCAO','EM_TERCEIRO','PRONTA_PARA_RETIRADA');
        IF NOT FOUND THEN
          RAISE EXCEPTION 'OS indisponível para pagamento.' USING ERRCODE = '23514';
        END IF;
        SELECT valor_total INTO v_total FROM public.ordens_servico_propostas
          WHERE os_id = NEW.os_id AND empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id
            AND situacao = 'AUTORIZADA' ORDER BY numero_versao DESC LIMIT 1;
        SELECT COALESCE(sum(valor),0) INTO v_pago FROM public.caixa_movimentos
          WHERE empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id
            AND os_id = NEW.os_id AND tipo = 'PAGAMENTO_OS';
        IF v_total IS NULL OR v_pago + NEW.valor > v_total THEN
          RAISE EXCEPTION 'Pagamento excede saldo autorizado.' USING ERRCODE = '23514';
        END IF;
    END IF;
    PERFORM public.korus_caixa_bloquear_aberto(
        NEW.empresa_id,
        NEW.filial_id,
        NEW.caixa_id
    );
    -- O momento representa o recebimento após adquirir os locks, não o início da espera.
    IF NEW.tipo IN ('PAGAMENTO_OS','PAGAMENTO_VENDA') THEN NEW.ocorrido_em := clock_timestamp(); END IF;
    SELECT tipo INTO v_tipo_chave
    FROM public.chaves_caixa
    WHERE empresa_id = NEW.empresa_id
      AND chave_idempotencia = NEW.chave_idempotencia
      AND filial_id = NEW.filial_id
      AND caixa_id = NEW.caixa_id
      AND ator_usuario_id = NEW.ator_usuario_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Chave de idempotência não corresponde ao movimento.'
            USING ERRCODE = '23514';
    END IF;
    IF NEW.tipo = 'PAGAMENTO_OS' THEN
        IF v_tipo_chave <> 'PAGAMENTO_OS' THEN
          RAISE EXCEPTION 'Comando incompatível com pagamento.' USING ERRCODE = '23514';
        END IF;
    ELSIF NEW.tipo = 'PAGAMENTO_VENDA' AND v_tipo_chave <> 'PAGAMENTO_VENDA' THEN
        RAISE EXCEPTION 'Comando incompatível com venda.' USING ERRCODE = '23514';
    ELSIF NEW.tipo = 'FUNDO' AND v_tipo_chave NOT IN ('ABRIR', 'FUNDO') THEN
        RAISE EXCEPTION 'Comando de idempotência incompatível com fundo.'
            USING ERRCODE = '23514';
    ELSIF NEW.tipo = 'SANGRIA' AND v_tipo_chave <> 'SANGRIA' THEN
        RAISE EXCEPTION 'Comando de idempotência incompatível com sangria.'
            USING ERRCODE = '23514';
    END IF;
    IF NEW.tipo NOT IN ('PAGAMENTO_OS','PAGAMENTO_VENDA') AND (NEW.motivo IS NULL OR char_length(btrim(NEW.motivo)) = 0) THEN
        RAISE EXCEPTION 'Fundo e sangria exigem motivo.'
            USING ERRCODE = '23514';
    END IF;
    IF NEW.tipo = 'SANGRIA' THEN
        SELECT COALESCE(SUM(
            CASE
                WHEN tipo IN ('FUNDO', 'PAGAMENTO_OS', 'PAGAMENTO_VENDA') AND meio = 'DINHEIRO' THEN valor
                WHEN tipo = 'SANGRIA' AND meio = 'DINHEIRO' THEN -valor
                ELSE 0
            END
        ), 0)
        INTO v_saldo_dinheiro
        FROM public.caixa_movimentos
        WHERE empresa_id = NEW.empresa_id
          AND filial_id = NEW.filial_id
          AND caixa_id = NEW.caixa_id;
        IF NEW.valor > v_saldo_dinheiro THEN
            RAISE EXCEPTION 'Saldo em dinheiro insuficiente para sangria.'
                USING ERRCODE = 'PCA02';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.korus_caixa_verificar_commit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_caixa_id UUID;
    v_empresa_id UUID;
    v_filial_id UUID;
    v_movimento_id UUID;
    v_fechamento_id UUID;
    v_usuario_id UUID;
    v_tipo public.caixa_comando_tipo;
    v_acao TEXT;
    v_entidade TEXT;
    v_entidade_id UUID;
    v_count INTEGER;
    v_meio public.caixa_meio_pagamento;
    v_esperado NUMERIC(30, 2);
    v_countado NUMERIC(11, 2);
    v_dinheiro NUMERIC(30, 2);
    v_resultado JSONB;
BEGIN
    IF TG_TABLE_NAME IN ('chaves_caixa', 'caixa_movimentos') THEN
        IF NEW.tipo::TEXT = 'PAGAMENTO_VENDA' THEN
            IF NOT EXISTS (
              SELECT FROM public.chaves_caixa c JOIN public.caixa_movimentos m USING(empresa_id,chave_idempotencia)
              JOIN public.pagamentos_venda p ON p.movimento_id=m.id
              JOIN public.vendas v ON v.id=p.venda_id
              WHERE c.empresa_id=NEW.empresa_id AND c.chave_idempotencia=NEW.chave_idempotencia
                AND v.estado='CONCLUIDA' AND m.ator_usuario_id=v.concluida_por
                AND c.resultado=jsonb_build_object('pagamentoId',p.id,'movimentoId',m.id,'vendaId',v.id)
            ) THEN RAISE EXCEPTION 'Pagamento sem venda ou recibo' USING ERRCODE='23514'; END IF;
            RETURN NULL;
        END IF;
        IF NEW.tipo::TEXT = 'PAGAMENTO_OS' THEN
            PERFORM public.korus_os_verificar_pagamento_commit(NEW.empresa_id, NEW.chave_idempotencia);
            RETURN NULL;
        END IF;
    END IF;
    IF TG_TABLE_NAME = 'chaves_caixa' THEN
        SELECT resultado INTO STRICT v_resultado
        FROM public.chaves_caixa
        WHERE empresa_id = NEW.empresa_id
          AND chave_idempotencia = NEW.chave_idempotencia;
        IF v_resultado IS NULL THEN
            RAISE EXCEPTION 'Comando de caixa sem resultado idempotente.'
                USING ERRCODE = '23514';
        END IF;
        IF NEW.tipo = 'ABRIR' THEN
            SELECT COUNT(*) INTO v_count
            FROM public.caixas c
            WHERE c.id = NEW.caixa_id
              AND c.empresa_id = NEW.empresa_id
              AND c.filial_id = NEW.filial_id
              AND c.aberta_por = NEW.ator_usuario_id;
        ELSIF NEW.tipo IN ('FUNDO', 'SANGRIA') THEN
            SELECT COUNT(*) INTO v_count
            FROM public.caixa_movimentos m
            WHERE m.empresa_id = NEW.empresa_id
              AND m.filial_id = NEW.filial_id
              AND m.caixa_id = NEW.caixa_id
              AND m.chave_idempotencia = NEW.chave_idempotencia
              AND m.ator_usuario_id = NEW.ator_usuario_id
              AND (
                  (NEW.tipo = 'FUNDO' AND m.tipo = 'FUNDO')
                  OR (NEW.tipo = 'SANGRIA' AND m.tipo = 'SANGRIA')
              );
        ELSE
            SELECT COUNT(*) INTO v_count
            FROM public.caixa_fechamentos f
            WHERE f.empresa_id = NEW.empresa_id
              AND f.filial_id = NEW.filial_id
              AND f.caixa_id = NEW.caixa_id
              AND f.chave_idempotencia = NEW.chave_idempotencia
              AND f.fechado_por = NEW.ator_usuario_id;
        END IF;
        IF v_count <> 1 THEN
            RAISE EXCEPTION 'Chave idempotente sem resultado de comando correspondente.'
                USING ERRCODE = '23514';
        END IF;
        RETURN NULL;
    ELSIF TG_TABLE_NAME = 'caixas' THEN
        v_caixa_id := NEW.id;
        v_empresa_id := NEW.empresa_id;
        v_filial_id := NEW.filial_id;
        v_usuario_id := NEW.aberta_por;
        IF NEW.fundo_inicial > 0 THEN
            SELECT COUNT(*) INTO v_count
            FROM public.caixa_movimentos m
            JOIN public.chaves_caixa c
              ON c.empresa_id = m.empresa_id
             AND c.chave_idempotencia = m.chave_idempotencia
            WHERE m.caixa_id = NEW.id
              AND m.empresa_id = NEW.empresa_id
              AND m.filial_id = NEW.filial_id
              AND m.tipo = 'FUNDO'
              AND m.valor = NEW.fundo_inicial
              AND c.tipo = 'ABRIR';
            IF v_count <> 1 THEN
                RAISE EXCEPTION 'Fundo inicial não foi registrado integralmente.'
                    USING ERRCODE = '23514';
            END IF;
        ELSIF EXISTS (
            SELECT 1 FROM public.caixa_movimentos m
            JOIN public.chaves_caixa c
              ON c.empresa_id = m.empresa_id
             AND c.chave_idempotencia = m.chave_idempotencia
            WHERE m.caixa_id = NEW.id AND c.tipo = 'ABRIR'
        ) THEN
            RAISE EXCEPTION 'Abertura sem fundo inicial não aceita movimento de abertura.'
                USING ERRCODE = '23514';
        END IF;
        v_acao := 'ABRIR_CAIXA';
        v_entidade := 'CAIXA';
        v_entidade_id := v_caixa_id;
    ELSIF TG_TABLE_NAME = 'caixa_movimentos' THEN
        v_movimento_id := NEW.id;
        v_empresa_id := NEW.empresa_id;
        v_filial_id := NEW.filial_id;
        v_usuario_id := NEW.ator_usuario_id;
        IF NEW.tipo = 'FUNDO' THEN
            v_acao := 'REGISTRAR_FUNDO_CAIXA';
        ELSIF NEW.tipo = 'SANGRIA' THEN
            v_acao := 'REGISTRAR_SANGRIA_CAIXA';
        ELSE
            RAISE EXCEPTION 'Pagamento de OS não habilitado na S04-11.'
                USING ERRCODE = '0A000';
        END IF;
        v_entidade := 'CAIXA_MOVIMENTO';
        v_entidade_id := v_movimento_id;
    ELSIF TG_TABLE_NAME = 'caixa_fechamentos' THEN
        v_fechamento_id := NEW.id;
        v_caixa_id := NEW.caixa_id;
        v_empresa_id := NEW.empresa_id;
        v_filial_id := NEW.filial_id;
        v_usuario_id := NEW.fechado_por;
        SELECT COUNT(*) INTO v_count
        FROM public.caixa_fechamento_contagens c
        WHERE c.fechamento_id = NEW.id
          AND c.empresa_id = NEW.empresa_id
          AND c.filial_id = NEW.filial_id
          AND c.caixa_id = NEW.caixa_id;
        IF v_count <> 4 THEN
            RAISE EXCEPTION 'Fechamento exige as quatro contagens.'
                USING ERRCODE = '23514';
        END IF;
        FOR v_meio IN SELECT unnest(enum_range(NULL::public.caixa_meio_pagamento)) LOOP
            SELECT COALESCE(SUM(
                CASE
                    WHEN m.tipo IN ('FUNDO', 'PAGAMENTO_OS', 'PAGAMENTO_VENDA') THEN m.valor
                    WHEN m.tipo = 'SANGRIA' THEN -m.valor
                    ELSE 0
                END
            ), 0)
            INTO v_esperado
            FROM public.caixa_movimentos m
            WHERE m.empresa_id = NEW.empresa_id
              AND m.filial_id = NEW.filial_id
              AND m.caixa_id = NEW.caixa_id
              AND m.meio = v_meio;
            SELECT contado, esperado INTO v_countado, v_dinheiro
            FROM public.caixa_fechamento_contagens c
            WHERE c.fechamento_id = NEW.id AND c.meio = v_meio;
            IF v_dinheiro IS DISTINCT FROM v_esperado THEN
                RAISE EXCEPTION 'Total esperado da contagem não corresponde ao ledger.'
                    USING ERRCODE = '23514';
            END IF;
        END LOOP;
        v_acao := 'FECHAR_CAIXA';
        v_entidade := 'CAIXA';
        v_entidade_id := v_caixa_id;
    ELSE
        RAISE EXCEPTION 'Tabela sem verificação transacional de caixa.'
            USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.eventos_auditoria a
        WHERE a.empresa_id = v_empresa_id
          AND a.filial_id = v_filial_id
          AND a.ator_tipo = 'USUARIO'
          AND a.ator_usuario_id = v_usuario_id
          AND a.acao = v_acao
          AND a.entidade = v_entidade
          AND a.entidade_id = v_entidade_id
          AND a.escopo = 'OPERACIONAL'
          AND a.resultado = 'SUCESSO'
    ) THEN
        RAISE EXCEPTION 'Mutação de caixa exige auditoria na mesma transação.'
            USING ERRCODE = '23514';
    END IF;

    IF TG_TABLE_NAME = 'caixas' THEN
        SELECT COUNT(*) INTO v_count
        FROM public.chaves_caixa c
        WHERE c.empresa_id = v_empresa_id
          AND c.filial_id = v_filial_id
          AND c.caixa_id = v_caixa_id
          AND c.tipo = 'ABRIR'
          AND c.ator_usuario_id = v_usuario_id;
        IF v_count <> 1 THEN
            RAISE EXCEPTION 'Abertura exige chave idempotente correspondente.'
                USING ERRCODE = '23514';
        END IF;
    ELSIF TG_TABLE_NAME = 'caixa_movimentos' THEN
        SELECT COUNT(*) INTO v_count
        FROM public.chaves_caixa c
        WHERE c.empresa_id = v_empresa_id
          AND c.filial_id = v_filial_id
          AND c.chave_idempotencia = NEW.chave_idempotencia
          AND c.caixa_id = NEW.caixa_id
          AND c.ator_usuario_id = v_usuario_id
          AND (
              (NEW.tipo = 'FUNDO' AND c.tipo IN ('ABRIR', 'FUNDO'))
              OR (NEW.tipo = 'SANGRIA' AND c.tipo = 'SANGRIA')
          );
        IF v_count <> 1 THEN
            RAISE EXCEPTION 'Movimento exige chave idempotente correspondente.'
                USING ERRCODE = '23514';
        END IF;
    ELSIF TG_TABLE_NAME = 'caixa_fechamentos' THEN
        SELECT COUNT(*) INTO v_count
        FROM public.chaves_caixa c
        WHERE c.empresa_id = v_empresa_id
          AND c.filial_id = v_filial_id
          AND c.chave_idempotencia = NEW.chave_idempotencia
          AND c.caixa_id = v_caixa_id
          AND c.tipo = 'FECHAR'
          AND c.ator_usuario_id = v_usuario_id;
        IF v_count <> 1 THEN
            RAISE EXCEPTION 'Fechamento exige chave idempotente correspondente.'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NULL;
END;
$$;

-- A venda é a única porta para captura de custos. O runtime não obtém INSERT
-- nem RETURNING na tabela privada, mesmo quando o operador realiza a venda.
CREATE FUNCTION public.korus_capturar_conclusao() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF OLD.estado<>'EM_ANDAMENTO' OR NEW.versao<>OLD.versao+1 OR OLD.expira_em IS NULL
    OR (NEW.expira_em,NEW.cliente_id,NEW.versao_comercial,NEW.tipo_ajuste,NEW.modalidade,NEW.valor_ajuste,NEW.ajuste_rejeitado)
      IS DISTINCT FROM (OLD.expira_em,OLD.cliente_id,OLD.versao_comercial,OLD.tipo_ajuste,OLD.modalidade,OLD.valor_ajuste,OLD.ajuste_rejeitado)
  THEN RAISE EXCEPTION 'Transição de conclusão inválida' USING ERRCODE='23514'; END IF;
  PERFORM public.korus_caixa_bloquear_aberto(NEW.empresa_id,NEW.filial_id,NEW.caixa_id);
  IF clock_timestamp()>=NEW.expira_em THEN
    -- A operação condicional devolve zero linhas. O coordenador responde 409
    -- e os vínculos diferidos impedem a confirmação de qualquer efeito parcial.
    RETURN NULL;
  END IF;
  INSERT INTO public.custos_itens_venda(empresa_id,filial_id,item_id,preco_custo)
    SELECT i.empresa_id,i.filial_id,i.id,p.preco_custo
    FROM public.itens_venda i JOIN public.produtos p ON p.id=i.produto_id
    WHERE i.venda_id=NEW.id AND i.removido_em IS NULL AND p.preco_custo IS NOT NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_capturar_conclusao() FROM PUBLIC;
CREATE TRIGGER capturar_conclusao BEFORE UPDATE ON public.vendas
  FOR EACH ROW WHEN (NEW.estado='CONCLUIDA') EXECUTE FUNCTION public.korus_capturar_conclusao();

-- Nenhuma escrita parcial pode sobreviver sem o respectivo fechamento da venda.
CREATE FUNCTION public.korus_exigir_conclusao() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE alvo uuid;
BEGIN
  IF TG_TABLE_NAME='itens_venda_unidades' THEN
    SELECT venda_id INTO alvo FROM public.itens_venda WHERE id=NEW.item_id;
  ELSE alvo:=NEW.venda_id; END IF;
  IF NOT EXISTS (SELECT FROM public.vendas WHERE id=alvo AND estado='CONCLUIDA') THEN
    RAISE EXCEPTION 'Conclusão ausente' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_exigir_conclusao() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER conferir_consumo AFTER INSERT OR UPDATE ON public.reservas_venda
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.estado='CONSUMIDA') EXECUTE FUNCTION public.korus_exigir_conclusao();
CREATE CONSTRAINT TRIGGER conferir_baixa AFTER INSERT ON public.movimentos_estoque
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.venda_id IS NOT NULL) EXECUTE FUNCTION public.korus_exigir_conclusao();
CREATE CONSTRAINT TRIGGER conferir_pagamento AFTER INSERT ON public.pagamentos_venda
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.korus_exigir_conclusao();
CREATE CONSTRAINT TRIGGER conferir_rateio AFTER INSERT OR UPDATE ON public.itens_venda
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.liquido IS NOT NULL) EXECUTE FUNCTION public.korus_exigir_conclusao();
CREATE CONSTRAINT TRIGGER conferir_unidade AFTER INSERT OR UPDATE ON public.itens_venda_unidades
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.liquido IS NOT NULL) EXECUTE FUNCTION public.korus_exigir_conclusao();

CREATE FUNCTION public.korus_conferir_conclusao() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  c jsonb:=NEW.comercial; pol public.politicas_comerciais_venda; recibo public.chaves_vendas;
  base numeric; ajuste numeric; total numeric; limite numeric; exige boolean;
  pago numeric; dinheiro numeric; troco numeric; sinal integer;
BEGIN
  SELECT * INTO recibo FROM public.chaves_vendas WHERE venda_id=NEW.id AND versao=NEW.versao
    AND acao='CONCLUIR_VENDA' AND ator_usuario_id=NEW.concluida_por;
  IF NOT FOUND OR recibo.resultado->'comercial' IS DISTINCT FROM c OR NOT EXISTS (
    SELECT FROM public.eventos_auditoria WHERE empresa_id=NEW.empresa_id AND filial_id=NEW.filial_id
    AND ator_usuario_id=NEW.concluida_por AND acao='CONCLUIR_VENDA' AND entidade='VENDA'
    AND entidade_id=NEW.id AND resultado='SUCESSO' AND escopo='OPERACIONAL'
  ) THEN RAISE EXCEPTION 'Conclusão sem recibo ou auditoria' USING ERRCODE='23514'; END IF;

  SELECT * INTO pol FROM public.politicas_comerciais_venda
    WHERE empresa_id=NEW.empresa_id AND (filial_id IS NULL OR filial_id=NEW.filial_id)
    ORDER BY filial_id NULLS LAST, versao DESC LIMIT 1;
  SELECT sum(preco_unitario*quantidade),sum(ajuste_rateado),sum(liquido) INTO base,ajuste,total
    FROM public.itens_venda WHERE venda_id=NEW.id AND removido_em IS NULL;
  sinal:=CASE WHEN NEW.tipo_ajuste='DESCONTO' THEN -1 ELSE 1 END;
  limite:=coalesce(CASE NEW.tipo_ajuste WHEN 'DESCONTO' THEN pol.limite_desconto WHEN 'ACRESCIMO' THEN pol.limite_acrescimo END,0);
  exige:=coalesce(NEW.valor_ajuste>CASE WHEN NEW.modalidade='PERCENTUAL' THEN limite ELSE round(base*limite/100,2) END,false);
  IF base IS NULL OR ajuste IS DISTINCT FROM (CASE WHEN NEW.modalidade='PERCENTUAL'
       THEN round(base*NEW.valor_ajuste/100,2) ELSE coalesce(NEW.valor_ajuste,0) END)
    OR total IS DISTINCT FROM base+sinal*ajuste
    OR NOT (c @> jsonb_build_object('subtotal',base::numeric(30,2)::text,'totalLiquido',total::numeric(30,2)::text,
      'valorMonetario',ajuste::numeric(30,2)::text,'versaoComercial',NEW.versao_comercial,
      'exigeAprovacao',exige,'ajusteRejeitado',false,'elegivelComercialmente',true,
      'limite',limite::numeric(5,2)::text,'limiteMonetario',round(base*limite/100,2)::text,
      'ajuste',CASE WHEN NEW.tipo_ajuste IS NOT NULL THEN jsonb_build_object('tipo',NEW.tipo_ajuste,
        'modalidade',NEW.modalidade,'valor',NEW.valor_ajuste::text) END,
      'politica',jsonb_build_object('id',pol.id,'versao',coalesce(pol.versao,0),
        'limiteDescontoPercentual',coalesce(pol.limite_desconto,0.00)::text,
        'limiteAcrescimoPercentual',coalesce(pol.limite_acrescimo,0.00)::text)))
    OR (exige AND NOT EXISTS (SELECT FROM public.aprovacoes_comerciais_venda a WHERE a.venda_id=NEW.id
      AND a.id::text=c->>'aprovacaoId' AND a.estado='APROVADA' AND c->>'estadoAprovacao'='APROVADA'
      AND a.versao_comercial=NEW.versao_comercial AND a.politica_id IS NOT DISTINCT FROM pol.id
      AND a.subtotal=base AND a.total_liquido=total AND a.valor_monetario=ajuste
      AND a.tipo=NEW.tipo_ajuste AND a.modalidade=NEW.modalidade AND a.valor=NEW.valor_ajuste))
    OR (NOT exige AND c->>'aprovacaoId' IS NOT NULL)
    OR (exige AND NOT EXISTS (
      SELECT FROM public.aprovacoes_comerciais_venda a WHERE a.venda_id=NEW.id AND a.estado='APROVADA'
        AND a.fotografia->'itens'=(SELECT jsonb_agg(jsonb_build_object(
          'id',i.id,'produtoId',i.produto_id,'localId',i.local_id,'precoUnitario',i.preco_unitario::text,
          'quantidade',i.quantidade,'unidadesIds',to_jsonb(m.unidades_ids)) ORDER BY i.id)
        FROM public.itens_venda i JOIN public.movimentos_estoque m ON m.item_venda_id=i.id
        WHERE i.venda_id=NEW.id AND i.removido_em IS NULL)))
  THEN RAISE EXCEPTION 'Fotografia comercial incompatível' USING ERRCODE='23514'; END IF;

  IF EXISTS (
    SELECT FROM public.itens_venda i
    LEFT JOIN public.movimentos_estoque m ON m.item_venda_id=i.id
    LEFT JOIN LATERAL (
      SELECT sum(r.quantidade) AS consumido, array_agg(r.unidade_id ORDER BY r.unidade_id)
        FILTER (WHERE r.unidade_id IS NOT NULL) AS ids
      FROM public.reservas_venda r WHERE r.item_id=i.id AND r.estado='CONSUMIDA'
    ) r ON true
    LEFT JOIN LATERAL (
      SELECT sum(u.liquido) AS valor,array_agg(u.unidade_id ORDER BY u.unidade_id) AS ids
      FROM public.itens_venda_unidades u WHERE u.item_id=i.id AND u.liquido IS NOT NULL
    ) u ON true
    WHERE i.venda_id=NEW.id AND (
      (i.removido_em IS NULL AND (
        i.liquido IS NULL OR i.liquido<>i.preco_unitario*i.quantidade+sinal*i.ajuste_rateado
        OR m.hash_conteudo IS DISTINCT FROM recibo.hash_conteudo
        OR m.quantidade IS DISTINCT FROM i.quantidade OR m.ator_usuario_id IS DISTINCT FROM NEW.concluida_por
        OR r.consumido IS DISTINCT FROM i.quantidade OR m.unidades_ids IS DISTINCT FROM coalesce(r.ids,'{}'::uuid[])
        OR u.ids IS DISTINCT FROM r.ids OR (i.controle_estoque='UNIDADES' AND
          (u.valor IS DISTINCT FROM i.liquido OR cardinality(u.ids) IS DISTINCT FROM i.quantidade))
        OR (i.controle_estoque='QUANTIDADE' AND r.ids IS NOT NULL)))
      OR (i.removido_em IS NOT NULL AND (r.consumido IS NOT NULL OR u.ids IS NOT NULL OR m.id IS NOT NULL))))
    OR EXISTS (SELECT FROM public.reservas_venda r LEFT JOIN public.unidades_fisicas u ON u.id=r.unidade_id
      WHERE r.venda_id=NEW.id AND (r.estado='ATIVA' OR (r.estado='CONSUMIDA' AND
        (r.resolvida_em<>NEW.concluida_em OR r.expira_em<>NEW.expira_em
          OR u.local_atual_id IS NOT NULL OR u.classificacao_atual IS NOT NULL))))
  THEN RAISE EXCEPTION 'Baixa ou rateio incompleto' USING ERRCODE='23514'; END IF;

  SELECT coalesce(sum(liquido),0),coalesce(sum(recebido) FILTER(WHERE meio='DINHEIRO'),0),
    coalesce(sum(recebido-liquido),0) INTO pago,dinheiro,troco FROM public.pagamentos_venda WHERE venda_id=NEW.id;
  IF pago<>total OR dinheiro<>NEW.dinheiro_recebido OR troco<>NEW.troco OR (total=0 AND dinheiro<>0)
    OR EXISTS (SELECT FROM public.pagamentos_venda p JOIN public.caixa_movimentos m ON m.id=p.movimento_id
      JOIN public.chaves_caixa k ON k.empresa_id=m.empresa_id AND k.chave_idempotencia=m.chave_idempotencia
      WHERE p.venda_id=NEW.id AND k.hash_conteudo<>recibo.hash_conteudo)
    OR EXISTS (SELECT FROM public.pagamentos_venda p JOIN public.pagamentos_venda q ON q.venda_id=p.venda_id
      WHERE p.venda_id=NEW.id AND p.meio='DINHEIRO' AND q.meio='DINHEIRO' AND p.ordem<q.ordem
        AND p.recebido>p.liquido AND q.liquido>0)
  THEN RAISE EXCEPTION 'Pagamentos incompatíveis' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_conferir_conclusao() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER conferir_conclusao AFTER UPDATE ON public.vendas
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.estado='CONCLUIDA') EXECUTE FUNCTION public.korus_conferir_conclusao();

COMMIT;
