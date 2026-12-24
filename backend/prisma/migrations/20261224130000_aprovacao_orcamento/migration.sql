BEGIN;

-- O limite registrado continua sendo o da política vigente, inclusive na exceção ORC-53.
ALTER TABLE public.aprovacoes_comerciais_venda
  DROP CONSTRAINT aprovacoes_comerciais_venda_check3,
  ADD CONSTRAINT aprovacao_valor_chk CHECK (
    subtotal >= 0 AND subtotal <> 'NaN' AND tipo IN ('DESCONTO','ACRESCIMO')
    AND ((modalidade='FIXO' AND valor=valor_monetario)
      OR (modalidade='PERCENTUAL' AND valor BETWEEN 0 AND 100 AND valor_monetario=round(subtotal*valor/100,2)))
    AND valor_monetario BETWEEN 0 AND subtotal
    AND total_liquido=subtotal+CASE WHEN tipo='DESCONTO' THEN -valor_monetario ELSE valor_monetario END
    AND (valor > CASE WHEN modalidade='PERCENTUAL' THEN limite ELSE round(subtotal*limite/100,2) END
      OR fotografia @> '{"divergenciaPrecoOrcamento":true}')
  );

-- A fotografia não pode autorizar a própria exceção. Conferir a referência imutável de B02.
CREATE POLICY conferir_origem ON public.aprovacoes_comerciais_venda AS RESTRICTIVE
  FOR INSERT TO korus_runtime WITH CHECK (
    (fotografia @> '{"divergenciaPrecoOrcamento":true}') = EXISTS (
      SELECT FROM public.origens_itens_venda o JOIN public.itens_venda i ON i.id=o.item_id
      WHERE o.venda_id=aprovacoes_comerciais_venda.venda_id AND o.preco_catalogo<>i.preco_unitario
    )
  );

-- Mantém as conferências diferidas de VND-03 e VND-07 e amplia a condição de VND-02.
CREATE OR REPLACE FUNCTION public.korus_conferir_conclusao() RETURNS trigger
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
  exige:=(NEW.tipo_ajuste IS NOT NULL AND EXISTS (
    SELECT FROM public.origens_itens_venda o JOIN public.itens_venda i ON i.id=o.item_id
    WHERE o.venda_id=NEW.id AND o.preco_catalogo<>i.preco_unitario
  )) OR coalesce(NEW.valor_ajuste>CASE WHEN NEW.modalidade='PERCENTUAL' THEN limite ELSE round(base*limite/100,2) END,false);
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

COMMIT;
