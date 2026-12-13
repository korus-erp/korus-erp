BEGIN;

-- A #84 não possui vínculo capaz de explicar uma reserva anterior.
LOCK TABLE public.saldos_estoque, public.saldos_locais, public.unidades_fisicas,
  public.reconciliacoes_estoque IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.saldos_estoque WHERE quantidade_reservada <> 0)
     OR EXISTS (
       SELECT FROM public.produtos p
       LEFT JOIN public.saldos_estoque s ON s.produto_id=p.id AND s.classificacao='PROPRIO_LOJA'
       WHERE coalesce(s.quantidade_disponivel,0) <>
         (SELECT coalesce(sum(quantidade),0) FROM public.saldos_locais WHERE produto_id=p.id)
     ) OR EXISTS (
       SELECT FROM public.produtos p
       WHERE p.controle_estoque='UNIDADES'
       AND EXISTS (SELECT FROM public.reconciliacoes_estoque WHERE produto_id=p.id)
       AND EXISTS (
         SELECT local_id, quantidade FROM public.saldos_locais WHERE produto_id=p.id AND quantidade>0
         EXCEPT SELECT local_atual_id,count(*) FROM public.unidades_fisicas
           WHERE produto_id=p.id AND classificacao_atual='PROPRIO_LOJA' GROUP BY local_atual_id
       )
     ) OR EXISTS (
       SELECT FROM public.produtos p WHERE p.controle_estoque='UNIDADES'
         AND EXISTS (SELECT FROM public.reconciliacoes_estoque WHERE produto_id=p.id)
         AND coalesce((SELECT quantidade_disponivel FROM public.saldos_estoque
           WHERE produto_id=p.id AND classificacao='PROPRIO_TERCEIRO'),0)
           <> (SELECT count(*) FROM public.unidades_fisicas WHERE produto_id=p.id AND classificacao_atual='PROPRIO_TERCEIRO')
     ) OR EXISTS (
       SELECT FROM public.unidades_fisicas u
       WHERE u.classificacao_atual='PROPRIO_LOJA'
         AND EXISTS (SELECT FROM public.reconciliacoes_estoque WHERE produto_id=u.produto_id)
         AND NOT EXISTS (SELECT FROM public.saldos_locais s WHERE s.produto_id=u.produto_id
           AND s.local_id=u.local_atual_id AND s.quantidade>0)
     ) THEN
    RAISE EXCEPTION 'Estoque legado sem lastro ou divergente. Revisar por filial, produto e local antes da implantação.';
  END IF;
END $$;

ALTER TABLE public.movimentos_estoque ADD COLUMN reservado_posterior integer,
  ADD COLUMN transito_posterior integer;
ALTER TABLE public.vendas ADD COLUMN expirada_em timestamptz(3);
CREATE INDEX vendas_pendentes_idx ON public.vendas(expira_em,id)
  WHERE expira_em IS NOT NULL AND estado IN ('EM_ANDAMENTO','AGUARDANDO_APROVACAO_DESCONTO');
ALTER TABLE public.chaves_vendas ADD COLUMN resultado jsonb,
  DROP CONSTRAINT chaves_vendas_acao_chk,
  ADD CONSTRAINT chaves_vendas_acao_chk CHECK (
    (acao='INICIAR_VENDA' AND estado='EM_ANDAMENTO' AND versao=1 AND cliente_id IS NULL AND expira_em IS NULL)
    OR (acao='VINCULAR_CLIENTE' AND estado='EM_ANDAMENTO' AND versao>1 AND cliente_id IS NOT NULL)
    OR (acao IN ('INCLUIR_ITEM','ALTERAR_ITEM','REMOVER_ITEM') AND versao>1 AND estado='EM_ANDAMENTO'
        AND expira_em IS NOT NULL AND resultado IS NOT NULL)
    OR (acao='CANCELAR_VENDA' AND estado='CANCELADA' AND versao>1)
  );
ALTER TABLE public.itens_venda ADD COLUMN removido_em timestamptz(3),
  ADD CONSTRAINT item_reserva_escopo UNIQUE(id,empresa_id,filial_id,venda_id,produto_id,local_id);

CREATE TYPE public.estado_reserva AS ENUM ('ATIVA','CONSUMIDA','LIBERADA','EXPIRADA');
CREATE TABLE public.reservas_venda (
  id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL,
  filial_id uuid NOT NULL,
  venda_id uuid NOT NULL,
  item_id uuid NOT NULL,
  produto_id uuid NOT NULL,
  local_id uuid NOT NULL,
  unidade_id uuid,
  origem_id uuid,
  quantidade integer NOT NULL CHECK (quantidade>0 AND (unidade_id IS NULL OR quantidade=1)),
  estado public.estado_reserva NOT NULL DEFAULT 'ATIVA',
  criada_em timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  expira_em timestamptz(3) NOT NULL,
  resolvida_em timestamptz(3),
  CHECK ((estado='ATIVA') = (resolvida_em IS NULL)),
  UNIQUE(id,item_id),
  FOREIGN KEY (origem_id,item_id) REFERENCES public.reservas_venda(id,item_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (item_id,empresa_id,filial_id,venda_id,produto_id,local_id)
    REFERENCES public.itens_venda(id,empresa_id,filial_id,venda_id,produto_id,local_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (unidade_id,empresa_id,filial_id,produto_id)
    REFERENCES public.unidades_fisicas(id,empresa_id,filial_id,produto_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX reserva_unidade_ativa ON public.reservas_venda(unidade_id)
  WHERE estado='ATIVA' AND unidade_id IS NOT NULL;
CREATE INDEX reservas_venda_venda_id_item_id_estado_idx ON public.reservas_venda(venda_id,item_id,estado);
CREATE INDEX reservas_item_ativas ON public.reservas_venda(item_id) INCLUDE (quantidade) WHERE estado='ATIVA';
CREATE INDEX reservas_local_ativas ON public.reservas_venda(produto_id,local_id) INCLUDE (quantidade) WHERE estado='ATIVA';

-- Cada revisão é imutável e também serve de recibo de repetição.
CREATE TABLE public.politicas_reserva (
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  filial_id uuid,
  chave uuid NOT NULL,
  usuario_id uuid NOT NULL,
  hash char(64) NOT NULL,
  versao integer NOT NULL CHECK (versao>0),
  minutos integer NOT NULL CHECK (minutos BETWEEN 5 AND 120),
  PRIMARY KEY(empresa_id,chave),
  UNIQUE NULLS NOT DISTINCT (empresa_id,filial_id,versao),
  FOREIGN KEY (filial_id,empresa_id) REFERENCES public.filiais(id,empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (usuario_id,empresa_id) REFERENCES public.usuarios(id,empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
ALTER TABLE public.politicas_reserva ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.politicas_reserva FORCE ROW LEVEL SECURITY;
ALTER TABLE public.reservas_venda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservas_venda FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.politicas_reserva,public.reservas_venda FROM PUBLIC,korus_runtime;
CREATE POLICY migrator ON public.politicas_reserva TO korus_migrator USING(true) WITH CHECK(true);
CREATE POLICY migrator ON public.reservas_venda TO korus_migrator USING(true) WITH CHECK(true);
CREATE POLICY escopo ON public.politicas_reserva AS RESTRICTIVE TO korus_runtime USING (
  empresa_id=nullif(current_setting('app.current_empresa_id',true),'')::uuid
  AND (filial_id IS NULL OR filial_id=nullif(current_setting('app.current_filial_id',true),'')::uuid)
  AND current_setting('app.current_access',true)='READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido()
);
CREATE POLICY leitura ON public.politicas_reserva FOR SELECT TO korus_runtime USING(true);
CREATE POLICY configurar ON public.politicas_reserva FOR INSERT TO korus_runtime WITH CHECK (
  current_setting('app.current_perfil',true)='ADMINISTRADOR'
  AND usuario_id=nullif(current_setting('app.current_usuario_id',true),'')::uuid
);
GRANT SELECT,INSERT ON public.politicas_reserva TO korus_runtime;

CREATE POLICY escopo ON public.reservas_venda AS RESTRICTIVE TO korus_runtime USING (
  empresa_id=nullif(current_setting('app.current_empresa_id',true),'')::uuid
  AND filial_id=nullif(current_setting('app.current_filial_id',true),'')::uuid
  AND current_setting('app.current_access',true)='READ_WRITE'
  AND current_setting('app.current_perfil',true) IN ('ADMINISTRADOR','OPERACIONAL')
  AND public.korus_authorization_contexto_atual_valido()
);
CREATE POLICY leitura ON public.reservas_venda FOR SELECT TO korus_runtime USING(true);

CREATE FUNCTION public.korus_carrinho_editavel(alvo uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (SELECT FROM public.vendas v WHERE v.id=alvo
    AND v.estado IN ('EM_ANDAMENTO','AGUARDANDO_APROVACAO_DESCONTO')
    AND (v.vendedor_id=nullif(current_setting('app.current_usuario_id',true),'')::uuid
      OR current_setting('app.current_perfil',true)='ADMINISTRADOR'))
$$;
REVOKE ALL ON FUNCTION public.korus_carrinho_editavel(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_carrinho_editavel(uuid) TO korus_runtime;
CREATE POLICY incluir ON public.reservas_venda FOR INSERT TO korus_runtime WITH CHECK (
  public.korus_carrinho_editavel(venda_id) AND (estado='ATIVA' OR (estado='LIBERADA' AND origem_id IS NOT NULL))
);
CREATE POLICY liberar ON public.reservas_venda FOR UPDATE TO korus_runtime
  USING (estado='ATIVA' AND public.korus_carrinho_editavel(venda_id))
  WITH CHECK (estado IN ('ATIVA','LIBERADA') AND public.korus_carrinho_editavel(venda_id));
GRANT SELECT,INSERT,UPDATE(estado,quantidade,resolvida_em) ON public.reservas_venda TO korus_runtime;
GRANT INSERT(id,empresa_id,filial_id,venda_id,produto_id,local_id,controle_estoque,nome_produto,preco_unitario,quantidade),
  UPDATE(quantidade,removido_em) ON public.itens_venda TO korus_runtime;
CREATE POLICY incluir ON public.itens_venda FOR INSERT TO korus_runtime WITH CHECK(public.korus_carrinho_editavel(venda_id));
CREATE POLICY editar ON public.itens_venda FOR UPDATE TO korus_runtime
  USING(removido_em IS NULL AND public.korus_carrinho_editavel(venda_id))
  WITH CHECK(public.korus_carrinho_editavel(venda_id));
GRANT INSERT ON public.itens_venda_unidades TO korus_runtime;
CREATE POLICY vinculo ON public.itens_venda_unidades FOR INSERT TO korus_runtime WITH CHECK (
  EXISTS (SELECT FROM public.itens_venda i WHERE i.id=item_id AND public.korus_carrinho_editavel(i.venda_id))
);
GRANT UPDATE(estado,expira_em) ON public.vendas TO korus_runtime;
DROP POLICY vincular ON public.vendas;
CREATE POLICY editar ON public.vendas FOR UPDATE TO korus_runtime USING (
  estado IN ('EM_ANDAMENTO','AGUARDANDO_APROVACAO_DESCONTO')
  AND (vendedor_id=nullif(current_setting('app.current_usuario_id',true),'')::uuid
    OR current_setting('app.current_perfil',true)='ADMINISTRADOR')
) WITH CHECK (estado IN ('EM_ANDAMENTO','CANCELADA') AND concluida_em IS NULL);

-- O mesmo efeito de saldo atende inclusão, fracionamento, cancelamento e expiração.
CREATE FUNCTION public.korus_saldo_reserva() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE delta integer;
BEGIN
  delta := CASE WHEN NEW.estado='ATIVA' THEN NEW.quantidade ELSE 0 END;
  IF TG_OP='UPDATE' THEN
    IF OLD.estado<>'ATIVA' OR NEW.quantidade>OLD.quantidade THEN
      RAISE EXCEPTION 'Transição de reserva inválida' USING ERRCODE='23514';
    END IF;
    delta := delta - OLD.quantidade;
  END IF;
  IF delta<>0 THEN
    UPDATE public.saldos_estoque SET quantidade_reservada=quantidade_reservada+delta,
      quantidade_disponivel=quantidade_disponivel-delta, atualizado_em=clock_timestamp()
    WHERE empresa_id=NEW.empresa_id AND filial_id=NEW.filial_id AND produto_id=NEW.produto_id
      AND classificacao='PROPRIO_LOJA';
    IF NOT FOUND THEN RAISE EXCEPTION 'Saldo ausente' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_saldo_reserva() FROM PUBLIC;
CREATE TRIGGER efeito_reserva AFTER INSERT OR UPDATE ON public.reservas_venda
  FOR EACH ROW EXECUTE FUNCTION public.korus_saldo_reserva();

-- O recibo histórico só contém os saldos observados na criação do movimento.
CREATE FUNCTION public.korus_snapshot_movimento() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  SELECT quantidade_reservada,quantidade_em_transito INTO NEW.reservado_posterior,NEW.transito_posterior
    FROM public.saldos_estoque WHERE empresa_id=NEW.empresa_id AND filial_id=NEW.filial_id
      AND produto_id=NEW.produto_id AND classificacao=NEW.classificacao;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_snapshot_movimento() FROM PUBLIC;
CREATE TRIGGER snapshot_movimento BEFORE INSERT ON public.movimentos_estoque
  FOR EACH ROW EXECUTE FUNCTION public.korus_snapshot_movimento();

-- A inclusão de um item só é confirmada com a reserva correspondente.
CREATE FUNCTION public.korus_verificar_item_reservado() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE item public.itens_venda; alvo uuid;
BEGIN
  IF TG_TABLE_NAME='itens_venda' THEN alvo:=NEW.id; ELSE alvo:=NEW.item_id; END IF;
  SELECT * INTO STRICT item FROM public.itens_venda WHERE id=alvo;
  IF (SELECT coalesce(sum(r.quantidade),0) FROM public.reservas_venda r
        WHERE r.item_id=alvo AND r.estado='ATIVA') <>
     (SELECT CASE WHEN item.removido_em IS NULL AND v.estado IN ('EM_ANDAMENTO','AGUARDANDO_APROVACAO_DESCONTO')
        THEN item.quantidade ELSE 0 END FROM public.vendas v WHERE v.id=item.venda_id)
     OR EXISTS (SELECT FROM public.reservas_venda r JOIN public.vendas v ON v.id=r.venda_id
        WHERE r.item_id=alvo AND r.estado='ATIVA' AND
         (r.expira_em IS DISTINCT FROM v.expira_em OR (r.unidade_id IS NOT NULL)<>(item.controle_estoque='UNIDADES'))) THEN
    RAISE EXCEPTION 'Reserva incompatível com o item' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_verificar_item_reservado() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER item_reservado AFTER INSERT OR UPDATE ON public.itens_venda
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.korus_verificar_item_reservado();
CREATE CONSTRAINT TRIGGER reserva_do_item AFTER INSERT OR UPDATE ON public.reservas_venda
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.korus_verificar_item_reservado();

-- Descoberta e processamento indivisíveis. Nenhum ID é aceito ou devolvido ao processador.
CREATE FUNCTION public.korus_expirar_proxima_venda() RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE alvo public.vendas; instante timestamptz(3); liberadas integer; esperados integer; obtidos integer;
BEGIN
  IF nullif(current_setting('app.current_usuario_id',true),'') IS NOT NULL THEN
    RETURN false;
  END IF;
  SELECT v.* INTO alvo FROM public.vendas v
    JOIN public.empresas e ON e.id=v.empresa_id AND e.status='ATIVA'
    JOIN public.filiais f ON f.id=v.filial_id AND f.empresa_id=e.id AND f.ativa
    WHERE v.estado IN ('EM_ANDAMENTO','AGUARDANDO_APROVACAO_DESCONTO')
      AND v.expira_em IS NOT NULL AND v.expira_em<=statement_timestamp()
    ORDER BY v.expira_em,v.id LIMIT 1 FOR UPDATE OF v SKIP LOCKED;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM set_config('korus.expiracao_empresa',alvo.empresa_id::text,true),
          set_config('korus.expiracao_filial',alvo.filial_id::text,true),
          set_config('korus.expiracao_venda',alvo.id::text,true);
  IF NOT public.korus_venda_escopo_expiracao(alvo.empresa_id,alvo.filial_id,alvo.id) THEN RETURN false; END IF;

  -- A liberação altera apenas o agregado. O produto serializa com RC-01 e movimentos.
  SELECT count(DISTINCT produto_id) INTO esperados FROM public.reservas_venda WHERE venda_id=alvo.id AND estado='ATIVA';
  PERFORM p.id FROM public.produtos p WHERE p.empresa_id=alvo.empresa_id AND p.filial_id=alvo.filial_id
    AND p.id IN (SELECT produto_id FROM public.reservas_venda WHERE venda_id=alvo.id AND estado='ATIVA')
    ORDER BY p.id FOR UPDATE;
  GET DIAGNOSTICS obtidos=ROW_COUNT;
  IF obtidos<>esperados THEN RAISE EXCEPTION 'Produto ausente na expiração'; END IF;
  PERFORM 1 FROM public.saldos_estoque s WHERE s.empresa_id=alvo.empresa_id AND s.filial_id=alvo.filial_id
    AND s.classificacao='PROPRIO_LOJA'
    AND s.produto_id IN (SELECT produto_id FROM public.reservas_venda WHERE venda_id=alvo.id AND estado='ATIVA')
    ORDER BY s.produto_id FOR UPDATE;
  GET DIAGNOSTICS obtidos=ROW_COUNT;
  IF obtidos<>esperados THEN RAISE EXCEPTION 'Saldo ausente na expiração'; END IF;
  instante:=date_trunc('milliseconds',clock_timestamp());
  IF instante<alvo.expira_em THEN RETURN false; END IF;
  UPDATE public.reservas_venda SET estado='EXPIRADA',resolvida_em=instante
    WHERE empresa_id=alvo.empresa_id AND filial_id=alvo.filial_id AND venda_id=alvo.id AND estado='ATIVA';
  GET DIAGNOSTICS liberadas=ROW_COUNT;
  UPDATE public.vendas SET estado='EXPIRADA',versao=versao+1,expirada_em=instante WHERE id=alvo.id;
  INSERT INTO public.eventos_auditoria(id,ator_tipo,ator_identificador_tecnico,ocorrido_em,acao,entidade,
    entidade_id,resultado,escopo,empresa_id,filial_id,antes,depois)
  VALUES(gen_random_uuid(),'SISTEMA','korus.vendas.expiracao',instante,'EXPIRAR_VENDA','VENDA',alvo.id,
    'SUCESSO','OPERACIONAL',alvo.empresa_id,alvo.filial_id,
    jsonb_build_object('versao',alvo.versao,'estado',alvo.estado),
    jsonb_build_object('versao',alvo.versao+1,'estado','EXPIRADA','reservasResolvidas',liberadas));
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.korus_expirar_proxima_venda() FROM PUBLIC,korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_expirar_proxima_venda() TO korus_vendas_expiracao;
COMMIT;
