BEGIN;

CREATE FUNCTION public.korus_referencia_venda(alvo uuid, empresa uuid, filial uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS(SELECT FROM public.vendas WHERE id=alvo AND empresa_id=empresa AND filial_id=filial)
    OR EXISTS(SELECT FROM public.itens_venda WHERE id=alvo AND empresa_id=empresa AND filial_id=filial)
    OR EXISTS(SELECT FROM public.operacoes_pos_venda WHERE id=alvo AND empresa_id=empresa AND filial_id=filial)
    OR EXISTS(SELECT FROM public.itens_pos_venda WHERE id=alvo AND empresa_id=empresa AND filial_id=filial)
    OR EXISTS(SELECT FROM public.inspecoes_venda WHERE id=alvo AND empresa_id=empresa AND filial_id=filial)
    OR EXISTS(SELECT FROM public.estornos_venda WHERE id=alvo AND empresa_id=empresa AND filial_id=filial)
    OR EXISTS(SELECT FROM public.pagamentos_venda WHERE id=alvo AND empresa_id=empresa AND filial_id=filial)
$$;
REVOKE ALL ON FUNCTION public.korus_referencia_venda(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_referencia_venda(uuid,uuid,uuid) TO korus_runtime;

CREATE OR REPLACE FUNCTION public.korus_guarda_pos_venda() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME='produtos' THEN
    IF public.korus_pendencia_pos_venda(NEW.id) THEN
      RAISE EXCEPTION 'Inspeção pendente' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='unidades_fisicas' THEN
    IF public.korus_unidade_vendida(NEW.id) THEN
      RAISE EXCEPTION 'Unidade vendida sem inspeção apta' USING ERRCODE='23514';
    END IF;
  ELSE
    -- BEFORE INSERT roda antes do WITH CHECK da RLS.
    IF session_user='korus_runtime' AND (
      NEW.empresa_id IS DISTINCT FROM nullif(current_setting('app.current_empresa_id',true),'')::uuid
      OR NEW.filial_id IS DISTINCT FROM nullif(current_setting('app.current_filial_id',true),'')::uuid
      OR current_setting('app.current_access',true) IS DISTINCT FROM 'READ_WRITE'
      OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE
    ) THEN
      RAISE EXCEPTION 'new row violates row-level security policy for table "movimentos_estoque"'
        USING ERRCODE='42501';
    END IF;
    IF (NEW.inspecao_venda_id IS NULL AND NEW.operacao_vinculada_id IS NOT NULL
      AND public.korus_referencia_venda(NEW.operacao_vinculada_id,NEW.empresa_id,NEW.filial_id))
      OR (NEW.inspecao_venda_id IS NOT NULL AND NOT EXISTS (
        SELECT FROM public.inspecoes_venda s JOIN public.operacoes_pos_venda o ON o.id=s.operacao_id
        JOIN public.vendas v ON v.id=o.venda_id
        WHERE s.id=NEW.inspecao_venda_id AND s.empresa_id=NEW.empresa_id AND s.filial_id=NEW.filial_id
          AND s.resultado='APTO_REVENDA' AND o.versao=v.versao+1))
      OR (NEW.sentido='AUMENTO' AND EXISTS (
        SELECT FROM public.unidades_fisicas u WHERE u.id=ANY(NEW.unidades_ids)
          AND u.empresa_id=NEW.empresa_id AND u.filial_id=NEW.filial_id
          AND public.korus_unidade_vendida(u.id)))
    THEN RAISE EXCEPTION 'Vínculo de venda incompatível' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP FUNCTION public.korus_referencia_venda(uuid);

REVOKE SELECT ON public.operacoes_pos_venda, public.inspecoes_venda FROM korus_runtime;
GRANT SELECT (id,empresa_id,filial_id,venda_id,acao,versao,ator_usuario_id,ocorrido_em,caixa_id,origem_id)
  ON public.operacoes_pos_venda TO korus_runtime;
GRANT SELECT (id,empresa_id,filial_id,venda_id,operacao_id,item_pos_venda_id,quantidade,resultado,local_id)
  ON public.inspecoes_venda TO korus_runtime;

CREATE FUNCTION public.korus_pos_venda_textos(alvo uuid)
RETURNS TABLE(id uuid, justificativa text, condicao text, destinacao text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  WITH venda AS (
    SELECT v.id, v.empresa_id, v.filial_id
    FROM public.vendas v JOIN public.filiais f ON f.id=v.filial_id AND f.empresa_id=v.empresa_id
    WHERE v.id=alvo AND v.empresa_id=nullif(current_setting('app.current_empresa_id',true),'')::uuid
      AND f.ativa AND current_setting('app.current_perfil',true)='ADMINISTRADOR'
      AND public.korus_authorization_contexto_atual_valido()
      AND (
        (current_setting('app.current_access',true)='READ_WRITE'
          AND v.filial_id=nullif(current_setting('app.current_filial_id',true),'')::uuid)
        OR (current_setting('app.current_access',true)='READ_ONLY'
          AND nullif(current_setting('app.current_filial_id',true),'') IS NULL)
      )
  )
  SELECT o.id, o.justificativa, NULL::text, NULL::text
    FROM venda v JOIN public.operacoes_pos_venda o ON (o.venda_id,o.empresa_id,o.filial_id)=(v.id,v.empresa_id,v.filial_id)
    WHERE o.justificativa IS NOT NULL
  UNION ALL
  SELECT s.id, NULL::text, s.condicao, s.destinacao
    FROM venda v JOIN public.inspecoes_venda s ON (s.venda_id,s.empresa_id,s.filial_id)=(v.id,v.empresa_id,v.filial_id)
$$;
REVOKE ALL ON FUNCTION public.korus_pos_venda_textos(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_pos_venda_textos(uuid) TO korus_runtime;

-- A projeção usa apenas efeitos imutáveis do comando correspondente.
CREATE FUNCTION public.korus_recibo_pos_venda(alvo uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object(
    'operacaoId',o.id,'origemId',o.origem_id,'caixaId',o.caixa_id,
    'ocorridoEm',to_char(o.ocorrido_em AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'total',coalesce(linhas.total,0::numeric(30,2))::text,
    'itens',coalesce(linhas.itens,'[]'::jsonb),
    'inspecoes',coalesce(inspecoes.itens,'[]'::jsonb),
    'estornos',coalesce(estornos.itens,'[]'::jsonb))
  FROM public.operacoes_pos_venda o
  CROSS JOIN LATERAL (
    SELECT sum(i.valor) AS total, jsonb_agg(jsonb_build_object(
      'id',i.id,'itemVendaId',i.item_venda_id,'produtoId',i.produto_id,'unidadeId',i.unidade_id,
      'quantidade',i.quantidade,'valor',i.valor::text,'resultado',coalesce(s.resultado,'PENDENTE_INSPECAO'))
      ORDER BY i.id) AS itens
    FROM public.itens_pos_venda i
    LEFT JOIN LATERAL (
      SELECT resultado FROM public.inspecoes_venda
      WHERE item_pos_venda_id=i.id AND operacao_id=o.id ORDER BY id LIMIT 1
    ) s ON true
    WHERE i.operacao_id=o.id
  ) linhas
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object(
      'id',s.id,'operacaoId',s.operacao_id,'itemPosVendaId',s.item_pos_venda_id,
      'produtoId',i.produto_id,'unidadeId',i.unidade_id,'resultado',s.resultado,
      'localId',s.local_id,'quantidade',s.quantidade,'movimentoId',m.id) ORDER BY s.id) AS itens
    FROM public.inspecoes_venda s JOIN public.itens_pos_venda i ON i.id=s.item_pos_venda_id
    LEFT JOIN public.movimentos_estoque m ON m.inspecao_venda_id=s.id
    WHERE s.operacao_id=o.id
  ) inspecoes
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object(
      'id',e.id,'pagamentoId',e.pagamento_id,'movimentoOriginalId',e.movimento_original_id,
      'meio',e.meio,'valor',e.valor::text,'confirmadoManualmente',e.confirmado_manualmente,
      'caixaId',e.caixa_id,'movimentoId',e.movimento_id,'operacaoId',e.operacao_id) ORDER BY e.id) AS itens
    FROM public.estornos_venda e WHERE e.operacao_id=o.id
  ) estornos
  WHERE o.id=alvo
$$;
REVOKE ALL ON FUNCTION public.korus_recibo_pos_venda(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_recibo_pos_venda(uuid) TO korus_runtime;

CREATE FUNCTION public.korus_recibo_pos_venda_ordenado(recibo jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE campo text;
BEGIN
  FOREACH campo IN ARRAY ARRAY['itens','inspecoes','estornos'] LOOP
    IF jsonb_typeof(recibo->campo) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
    recibo:=jsonb_set(recibo,ARRAY[campo],(
      SELECT coalesce(jsonb_agg(item ORDER BY (item->>'id') COLLATE "C"),'[]'::jsonb)
      FROM jsonb_array_elements(recibo->campo) AS itens(item)));
  END LOOP;
  RETURN recibo;
END $$;
REVOKE ALL ON FUNCTION public.korus_recibo_pos_venda_ordenado(jsonb) FROM PUBLIC;

CREATE FUNCTION public.korus_validar_recibo_pos_venda() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE esperado jsonb;
BEGIN
  SELECT public.korus_recibo_pos_venda(o.id) INTO esperado
  FROM public.operacoes_pos_venda o JOIN public.vendas v ON v.id=o.venda_id
  WHERE (o.venda_id,o.empresa_id,o.filial_id,o.versao,o.acao,o.ator_usuario_id)=
    (NEW.venda_id,NEW.empresa_id,NEW.filial_id,NEW.versao,NEW.acao,NEW.ator_usuario_id)
    AND o.empresa_id=nullif(current_setting('app.current_empresa_id',true),'')::uuid
    AND o.filial_id=nullif(current_setting('app.current_filial_id',true),'')::uuid
    AND o.ator_usuario_id=nullif(current_setting('app.current_usuario_id',true),'')::uuid
    AND current_setting('app.current_perfil',true)='ADMINISTRADOR'
    AND current_setting('app.current_access',true)='READ_WRITE'
    AND public.korus_authorization_contexto_atual_valido()
    AND v.versao=NEW.versao AND v.estado=NEW.estado
    AND v.cliente_id IS NOT DISTINCT FROM NEW.cliente_id AND v.expira_em IS NOT DISTINCT FROM NEW.expira_em;
  IF esperado IS NULL OR esperado IS DISTINCT FROM public.korus_recibo_pos_venda_ordenado(NEW.resultado) THEN
    RAISE EXCEPTION 'Recibo incompatível com efeitos do pós-venda' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_validar_recibo_pos_venda() FROM PUBLIC;
CREATE TRIGGER validar_recibo_pos_venda BEFORE INSERT ON public.chaves_vendas
  FOR EACH ROW WHEN (NEW.acao IN ('CANCELAR_CONCLUIDA','DEVOLVER_VENDA','INSPECIONAR_VENDA'))
  EXECUTE FUNCTION public.korus_validar_recibo_pos_venda();

-- Preserva inclusive a ordem original de recibos válidos. Corrige somente divergências
-- com base nos efeitos da própria versão, sem consultar a versão corrente da venda.
WITH recibos AS (
  SELECT o.empresa_id,o.filial_id,o.venda_id,o.versao,public.korus_recibo_pos_venda(o.id) AS esperado
  FROM public.operacoes_pos_venda o
)
UPDATE public.chaves_vendas c SET resultado=r.esperado
FROM recibos r
WHERE (c.empresa_id,c.filial_id,c.venda_id,c.versao)=(r.empresa_id,r.filial_id,r.venda_id,r.versao)
  AND public.korus_recibo_pos_venda_ordenado(c.resultado) IS DISTINCT FROM r.esperado;

COMMIT;
