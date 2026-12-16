BEGIN;

-- Os itens efetivos são imutáveis após a conclusão e estão disponíveis antes do cabeçalho de pós-venda.
CREATE FUNCTION public.korus_pos_venda_bloquear_produtos(empresa uuid, filial uuid, venda uuid)
RETURNS TABLE(id uuid, excluido boolean)
LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $$
  SELECT p.id, p.excluido_em IS NOT NULL
  FROM public.produtos p
  WHERE p.empresa_id=empresa AND p.filial_id=filial AND EXISTS (
    SELECT FROM public.itens_venda i
    WHERE i.venda_id=venda AND i.empresa_id=empresa AND i.filial_id=filial
      AND i.produto_id=p.id AND i.removido_em IS NULL AND i.liquido IS NOT NULL
  ) ORDER BY p.id FOR UPDATE OF p
$$;
REVOKE ALL ON FUNCTION public.korus_pos_venda_bloquear_produtos(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_pos_venda_bloquear_produtos(uuid,uuid,uuid) TO korus_runtime;

CREATE OR REPLACE FUNCTION public.korus_inserir_pos_venda() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE atual int; op public.operacoes_pos_venda;
BEGIN
  SELECT versao INTO atual FROM public.vendas
  WHERE id=NEW.venda_id AND empresa_id=NEW.empresa_id AND filial_id=NEW.filial_id
    AND concluida_em IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venda incompatível' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='operacoes_pos_venda' THEN
    op:=NEW;
    IF op.origem_id IS NOT NULL AND NOT EXISTS (
      SELECT FROM public.operacoes_pos_venda WHERE id=op.origem_id AND origem_id IS NULL AND versao<=atual
    ) THEN RAISE EXCEPTION 'Origem inválida' USING ERRCODE='23514'; END IF;
    PERFORM FROM public.korus_pos_venda_bloquear_produtos(op.empresa_id,op.filial_id,op.venda_id);
    IF op.caixa_id IS NOT NULL THEN
      PERFORM public.korus_caixa_bloquear_aberto(op.empresa_id,op.filial_id,op.caixa_id);
    END IF;
    NEW.ocorrido_em:=clock_timestamp();
  ELSE
    SELECT id, origem_id, versao, ator_usuario_id
      INTO STRICT op.id, op.origem_id, op.versao, op.ator_usuario_id
      FROM public.operacoes_pos_venda WHERE id=NEW.operacao_id;
    IF op.origem_id IS NOT NULL AND TG_TABLE_NAME<>'inspecoes_venda' THEN
      RAISE EXCEPTION 'Inspeção sem efeito financeiro' USING ERRCODE='23514';
    END IF;
    IF TG_TABLE_NAME='inspecoes_venda' THEN
      IF NOT EXISTS (SELECT FROM public.itens_pos_venda i WHERE i.id=NEW.item_pos_venda_id
        AND i.operacao_id=coalesce(op.origem_id,op.id))
      THEN RAISE EXCEPTION 'Item fora da operação' USING ERRCODE='23514'; END IF;
    END IF;
  END IF;
  IF op.versao<>atual+1 OR op.ator_usuario_id IS DISTINCT FROM nullif(current_setting('app.current_usuario_id',true),'')::uuid
  THEN RAISE EXCEPTION 'Operação fora da versão ou ator' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;

-- O cabeçalho da operação já deve ter adquirido os locks de venda, produtos e caixa.
CREATE FUNCTION public.korus_ordem_estorno_venda() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE venda uuid;
BEGIN
  IF TG_TABLE_NAME='caixa_movimentos' THEN venda:=NEW.venda_id; END IF;
  IF NOT EXISTS (
    SELECT FROM public.operacoes_pos_venda o JOIN public.vendas v ON v.id=o.venda_id
    WHERE (TG_TABLE_NAME='chaves_caixa' OR o.venda_id=venda)
      AND o.empresa_id=NEW.empresa_id AND o.filial_id=NEW.filial_id
      AND o.caixa_id=NEW.caixa_id AND o.ator_usuario_id=NEW.ator_usuario_id AND o.versao=v.versao+1
  ) THEN RAISE EXCEPTION 'Estorno exige operação de pós-venda em andamento' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_ordem_estorno_venda() FROM PUBLIC;
CREATE TRIGGER caixa_movimentos_ordem_estorno BEFORE INSERT ON public.caixa_movimentos
  FOR EACH ROW WHEN (NEW.tipo='ESTORNO_VENDA') EXECUTE FUNCTION public.korus_ordem_estorno_venda();
CREATE TRIGGER chaves_caixa_ordem_estorno BEFORE INSERT ON public.chaves_caixa
  FOR EACH ROW WHEN (NEW.tipo='ESTORNO_VENDA') EXECUTE FUNCTION public.korus_ordem_estorno_venda();

-- Uma linha privada por produto. O xid da transação inclui escritas em savepoints.
-- Escritas ordinárias continuam permitidas em transações sem reposição do mesmo produto.
CREATE TABLE public.escritas_saldo_estoque (
  produto_id uuid PRIMARY KEY,
  transacao xid8 NOT NULL,
  reposicao_venda boolean NOT NULL
);
ALTER TABLE public.escritas_saldo_estoque ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.escritas_saldo_estoque FORCE ROW LEVEL SECURITY;
CREATE POLICY migrator ON public.escritas_saldo_estoque TO korus_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON public.escritas_saldo_estoque FROM PUBLIC, korus_runtime;

CREATE FUNCTION public.korus_registrar_escrita_saldo(produto uuid, reposicao boolean) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  INSERT INTO public.escritas_saldo_estoque AS escrita (produto_id, transacao, reposicao_venda)
  VALUES (produto, pg_current_xact_id(), reposicao)
  ON CONFLICT (produto_id) DO UPDATE
    SET transacao=EXCLUDED.transacao, reposicao_venda=EXCLUDED.reposicao_venda
    WHERE escrita.transacao<>EXCLUDED.transacao OR escrita.reposicao_venda=EXCLUDED.reposicao_venda;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Reposição de venda incompatível com edição direta de saldo na mesma transação'
      USING ERRCODE='23514';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.korus_registrar_escrita_saldo(uuid,boolean) FROM PUBLIC;

CREATE FUNCTION public.korus_marcar_escrita_direta_saldo() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF TG_OP='UPDATE' AND OLD.produto_id<>NEW.produto_id THEN
    PERFORM public.korus_registrar_escrita_saldo(OLD.produto_id, false);
  END IF;
  PERFORM public.korus_registrar_escrita_saldo(NEW.produto_id, false);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_marcar_escrita_direta_saldo() FROM PUBLIC;

CREATE TRIGGER saldo_local_inserido AFTER INSERT ON public.saldos_locais
  FOR EACH ROW WHEN (CURRENT_USER='korus_runtime' AND NEW.quantidade<>0)
  EXECUTE FUNCTION public.korus_marcar_escrita_direta_saldo();
CREATE TRIGGER saldo_local_alterado AFTER UPDATE ON public.saldos_locais
  FOR EACH ROW WHEN (CURRENT_USER='korus_runtime' AND (OLD.* IS DISTINCT FROM NEW.*))
  EXECUTE FUNCTION public.korus_marcar_escrita_direta_saldo();
CREATE TRIGGER saldo_estoque_inserido AFTER INSERT ON public.saldos_estoque
  FOR EACH ROW WHEN (CURRENT_USER='korus_runtime' AND NEW.classificacao='PROPRIO_LOJA'
    AND (NEW.quantidade_disponivel<>0 OR NEW.quantidade_reservada<>0 OR NEW.quantidade_em_transito<>0))
  EXECUTE FUNCTION public.korus_marcar_escrita_direta_saldo();
CREATE TRIGGER saldo_estoque_alterado AFTER UPDATE ON public.saldos_estoque
  FOR EACH ROW WHEN (CURRENT_USER='korus_runtime' AND (OLD.classificacao='PROPRIO_LOJA' OR NEW.classificacao='PROPRIO_LOJA')
    AND (OLD.empresa_id,OLD.filial_id,OLD.produto_id,OLD.classificacao,OLD.quantidade_disponivel,
      OLD.quantidade_reservada,OLD.quantidade_em_transito) IS DISTINCT FROM
    (NEW.empresa_id,NEW.filial_id,NEW.produto_id,NEW.classificacao,NEW.quantidade_disponivel,
      NEW.quantidade_reservada,NEW.quantidade_em_transito))
  EXECUTE FUNCTION public.korus_marcar_escrita_direta_saldo();

CREATE FUNCTION public.korus_reposicao_quantitativa_venda() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  inspecao record;
  saldo public.saldos_estoque;
BEGIN
  IF TG_WHEN='BEFORE' THEN
    SELECT s.quantidade, s.local_id, s.resultado, i.produto_id, i.unidade_id,
      p.controle_estoque, p.excluido_em, o.ator_usuario_id INTO inspecao
    FROM public.inspecoes_venda s
    JOIN public.itens_pos_venda i ON i.id=s.item_pos_venda_id
    JOIN public.produtos p ON p.id=i.produto_id
    JOIN public.operacoes_pos_venda o ON o.id=s.operacao_id
    WHERE s.id=NEW.inspecao_venda_id AND s.empresa_id=NEW.empresa_id AND s.filial_id=NEW.filial_id;
    IF NOT FOUND OR inspecao.produto_id<>NEW.produto_id THEN
      RAISE EXCEPTION 'Produto incompatível com inspeção' USING ERRCODE='23514';
    END IF;
    IF inspecao.controle_estoque<>'QUANTIDADE' THEN RETURN NEW; END IF;
    IF inspecao.resultado<>'APTO_REVENDA' OR inspecao.local_id IS DISTINCT FROM NEW.local_id
      OR inspecao.quantidade<>NEW.quantidade OR inspecao.unidade_id IS NOT NULL
      OR inspecao.excluido_em IS NOT NULL OR NEW.unidades_ids IS DISTINCT FROM '{}'::uuid[]
      OR inspecao.ator_usuario_id<>NEW.ator_usuario_id THEN
      RAISE EXCEPTION 'Entrada incompatível com inspeção quantitativa' USING ERRCODE='23514';
    END IF;

    -- O HTTP já detém o destino. SQL direto não pode esperar por um local após travar o caixa.
    IF NOT pg_try_advisory_xact_lock(hashtext(NEW.empresa_id::text),hashtext('local:' || NEW.local_id::text)) THEN
      RAISE EXCEPTION 'Local de reposição ocupado' USING ERRCODE='55P03';
    END IF;
    PERFORM FROM public.saldos_locais
      WHERE empresa_id=NEW.empresa_id AND filial_id=NEW.filial_id AND produto_id=NEW.produto_id
        AND local_id=NEW.local_id FOR UPDATE NOWAIT;
    SELECT * INTO saldo FROM public.saldos_estoque
      WHERE empresa_id=NEW.empresa_id AND filial_id=NEW.filial_id AND produto_id=NEW.produto_id
        AND classificacao='PROPRIO_LOJA' FOR UPDATE NOWAIT;
    IF NOT FOUND OR saldo.quantidade_disponivel::bigint+saldo.quantidade_reservada+NEW.quantidade>2147483647 THEN
      RAISE EXCEPTION 'Saldo agregado incompatível com reposição' USING ERRCODE='23514';
    END IF;
    NEW.disponivel_anterior:=saldo.quantidade_disponivel;
    NEW.disponivel_posterior:=saldo.quantidade_disponivel+NEW.quantidade;
    RETURN NEW;
  END IF;

  -- AFTER INSERT só aplica o efeito quando a entrada foi realmente inserida.
  IF EXISTS (SELECT FROM public.produtos WHERE id=NEW.produto_id AND controle_estoque='QUANTIDADE') THEN
    PERFORM public.korus_registrar_escrita_saldo(NEW.produto_id, true);
    INSERT INTO public.saldos_locais AS saldo_local (empresa_id, filial_id, produto_id, local_id, quantidade)
      VALUES (NEW.empresa_id, NEW.filial_id, NEW.produto_id, NEW.local_id, NEW.quantidade)
      ON CONFLICT (empresa_id, filial_id, produto_id, local_id) DO UPDATE
      SET quantidade=saldo_local.quantidade+EXCLUDED.quantidade;
    UPDATE public.saldos_estoque SET quantidade_disponivel=quantidade_disponivel+NEW.quantidade,
      atualizado_em=clock_timestamp()
      WHERE empresa_id=NEW.empresa_id AND filial_id=NEW.filial_id AND produto_id=NEW.produto_id
        AND classificacao='PROPRIO_LOJA'
        AND quantidade_disponivel::bigint+quantidade_reservada+NEW.quantidade<=2147483647
      RETURNING quantidade_disponivel INTO saldo.quantidade_disponivel;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Saldo agregado incompatível com reposição' USING ERRCODE='23514';
    END IF;
    -- Em um INSERT com várias entradas, cada recibo reflete o crédito que acabou de ser aplicado.
    IF saldo.quantidade_disponivel<>NEW.disponivel_posterior THEN
      UPDATE public.movimentos_estoque SET disponivel_anterior=saldo.quantidade_disponivel-NEW.quantidade,
        disponivel_posterior=saldo.quantidade_disponivel WHERE id=NEW.id;
    END IF;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_reposicao_quantitativa_venda() FROM PUBLIC;
CREATE TRIGGER reposicao_quantitativa_preparar BEFORE INSERT ON public.movimentos_estoque
  FOR EACH ROW WHEN (NEW.inspecao_venda_id IS NOT NULL) EXECUTE FUNCTION public.korus_reposicao_quantitativa_venda();
CREATE TRIGGER reposicao_quantitativa_aplicar AFTER INSERT ON public.movimentos_estoque
  FOR EACH ROW WHEN (NEW.inspecao_venda_id IS NOT NULL) EXECUTE FUNCTION public.korus_reposicao_quantitativa_venda();

COMMIT;
