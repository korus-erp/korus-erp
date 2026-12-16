BEGIN;

ALTER TABLE public.vendas
  ADD COLUMN versao_comercial integer NOT NULL DEFAULT 0 CHECK (versao_comercial >= 0),
  ADD COLUMN tipo_ajuste text,
  ADD COLUMN modalidade text,
  ADD COLUMN valor_ajuste numeric(30,2),
  ADD COLUMN ajuste_rejeitado boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT venda_ajuste_chk CHECK (
    (tipo_ajuste IS NULL AND modalidade IS NULL AND valor_ajuste IS NULL AND NOT ajuste_rejeitado)
    OR (num_nonnulls(tipo_ajuste,modalidade,valor_ajuste)=3
      AND tipo_ajuste IN ('DESCONTO','ACRESCIMO') AND modalidade IN ('FIXO','PERCENTUAL')
      AND valor_ajuste >= 0 AND valor_ajuste <> 'NaN'
      AND (modalidade='FIXO' OR valor_ajuste <= 100))
  );
CREATE FUNCTION public.korus_versao_comercial() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF NEW.versao_comercial < OLD.versao_comercial OR
    ((NEW.tipo_ajuste,NEW.modalidade,NEW.valor_ajuste) IS DISTINCT FROM
     (OLD.tipo_ajuste,OLD.modalidade,OLD.valor_ajuste) AND NEW.versao_comercial=OLD.versao_comercial) THEN
    RAISE EXCEPTION 'Versão comercial incompatível' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_versao_comercial() FROM PUBLIC;
CREATE TRIGGER versao_comercial BEFORE UPDATE OF versao_comercial,tipo_ajuste,modalidade,valor_ajuste ON public.vendas
  FOR EACH ROW EXECUTE FUNCTION public.korus_versao_comercial();

GRANT UPDATE(versao_comercial,tipo_ajuste,modalidade,valor_ajuste,ajuste_rejeitado)
  ON public.vendas TO korus_runtime;
ALTER POLICY editar ON public.vendas WITH CHECK (
  estado IN ('EM_ANDAMENTO','AGUARDANDO_APROVACAO_DESCONTO','CANCELADA') AND concluida_em IS NULL
);

ALTER TABLE public.chaves_vendas DROP CONSTRAINT chaves_vendas_acao_chk,
  ADD CONSTRAINT chaves_vendas_acao_chk CHECK (
    (acao='INICIAR_VENDA' AND estado='EM_ANDAMENTO' AND versao=1 AND cliente_id IS NULL AND expira_em IS NULL)
    OR (acao='VINCULAR_CLIENTE' AND estado='EM_ANDAMENTO' AND versao>1 AND cliente_id IS NOT NULL)
    OR (acao IN ('INCLUIR_ITEM','ALTERAR_ITEM','REMOVER_ITEM','AJUSTAR_VENDA','APROVAR_AJUSTE','REJEITAR_AJUSTE')
        AND versao>1 AND estado='EM_ANDAMENTO' AND expira_em IS NOT NULL AND resultado IS NOT NULL)
    OR (acao='SOLICITAR_APROVACAO' AND versao>1 AND estado='AGUARDANDO_APROVACAO_DESCONTO'
        AND expira_em IS NOT NULL AND resultado IS NOT NULL)
    OR (acao='CANCELAR_VENDA' AND estado='CANCELADA' AND versao>1)
  );

CREATE TABLE public.politicas_comerciais_venda (
  id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL,
  filial_id uuid,
  chave uuid NOT NULL,
  hash char(64) NOT NULL,
  usuario_id uuid NOT NULL,
  versao integer NOT NULL,
  limite_desconto numeric(5,2) NOT NULL,
  limite_acrescimo numeric(5,2) NOT NULL,
  criada_em timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (empresa_id,chave),
  UNIQUE (id,empresa_id,versao),
  UNIQUE NULLS NOT DISTINCT (empresa_id,filial_id,versao),
  CHECK (versao > 0 AND hash ~ '^[0-9a-f]{64}$'),
  CHECK (limite_desconto BETWEEN 0 AND 100 AND limite_acrescimo BETWEEN 0 AND 100),
  FOREIGN KEY (empresa_id) REFERENCES public.empresas(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (filial_id,empresa_id) REFERENCES public.filiais(id,empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (usuario_id,empresa_id) REFERENCES public.usuarios(id,empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE public.aprovacoes_comerciais_venda (
  id uuid PRIMARY KEY,
  empresa_id uuid NOT NULL,
  filial_id uuid NOT NULL,
  venda_id uuid NOT NULL,
  versao_comercial integer NOT NULL,
  versao_venda integer NOT NULL,
  fotografia jsonb NOT NULL,
  hash char(64) NOT NULL,
  politica_id uuid,
  versao_politica integer NOT NULL,
  limite numeric(5,2) NOT NULL,
  subtotal numeric(30,2) NOT NULL,
  tipo text NOT NULL,
  modalidade text NOT NULL,
  valor numeric(30,2) NOT NULL,
  valor_monetario numeric(30,2) NOT NULL,
  total_liquido numeric(30,2) NOT NULL,
  solicitante_id uuid NOT NULL,
  justificativa text NOT NULL,
  solicitada_em timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  estado text NOT NULL DEFAULT 'PENDENTE',
  decisor_id uuid,
  decisao text,
  justificativa_decisao text,
  autoaprovacao boolean NOT NULL DEFAULT false,
  decidida_em timestamptz(3),
  invalidada_em timestamptz(3),
  motivo_invalidacao text,
  UNIQUE (venda_id,versao_venda),
  CHECK (versao_comercial > 0 AND versao_venda > 0 AND hash ~ '^[0-9a-f]{64}$'
    AND jsonb_typeof(fotografia)='object' AND length(btrim(justificativa)) BETWEEN 1 AND 500),
  CHECK (fotografia @> jsonb_build_object('empresaId',empresa_id,'filialId',filial_id,'vendaId',venda_id,
    'versaoComercial',versao_comercial,'subtotal',subtotal::text,'valorMonetario',valor_monetario::text,
    'totalLiquido',total_liquido::text,'limite',limite::text,
    'ajuste',jsonb_build_object('tipo',tipo,'modalidade',modalidade,'valor',valor::text),
    'politica',jsonb_build_object('id',politica_id,'versao',versao_politica))
    AND fotografia ? 'itens' AND jsonb_array_length(fotografia->'itens')>0),
  CHECK ((politica_id IS NULL AND versao_politica=0 AND limite=0)
    OR (politica_id IS NOT NULL AND versao_politica>0 AND limite BETWEEN 0 AND 100)),
  CHECK (subtotal >= 0 AND subtotal <> 'NaN' AND tipo IN ('DESCONTO','ACRESCIMO')
    AND ((modalidade='FIXO' AND valor=valor_monetario AND valor>round(subtotal*limite/100,2))
      OR (modalidade='PERCENTUAL' AND valor>limite AND valor<=100 AND valor_monetario=round(subtotal*valor/100,2)))
    AND valor_monetario BETWEEN 0 AND subtotal
    AND total_liquido=subtotal+CASE WHEN tipo='DESCONTO' THEN -valor_monetario ELSE valor_monetario END),
  CHECK (estado IN ('PENDENTE','APROVADA','REJEITADA','INVALIDADA')
    AND ((estado='INVALIDADA' AND invalidada_em IS NOT NULL AND motivo_invalidacao IS NOT NULL)
      OR (estado<>'INVALIDADA' AND invalidada_em IS NULL AND motivo_invalidacao IS NULL))),
  CHECK ((estado IN ('PENDENTE','INVALIDADA') AND NOT autoaprovacao
      AND num_nonnulls(decisao,decisor_id,decidida_em,justificativa_decisao)=0)
    OR (num_nonnulls(decisao,decisor_id,decidida_em)=3 AND
      ((decisao='APROVAR' AND estado IN ('APROVADA','INVALIDADA'))
       OR (decisao='REJEITAR' AND estado='REJEITADA' AND justificativa_decisao IS NOT NULL))
      AND autoaprovacao=(decisao='APROVAR' AND decisor_id=solicitante_id))),
  CHECK (length(btrim(justificativa_decisao)) BETWEEN 1 AND 500),
  FOREIGN KEY (venda_id,empresa_id,filial_id) REFERENCES public.vendas(id,empresa_id,filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (politica_id,empresa_id,versao_politica) REFERENCES public.politicas_comerciais_venda(id,empresa_id,versao) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (solicitante_id,empresa_id) REFERENCES public.usuarios(id,empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (decisor_id,empresa_id) REFERENCES public.usuarios(id,empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX aprovacao_vigente ON public.aprovacoes_comerciais_venda(venda_id)
  WHERE estado IN ('PENDENTE','APROVADA');
CREATE INDEX fila_comercial ON public.aprovacoes_comerciais_venda(empresa_id,filial_id,solicitada_em,id);

CREATE FUNCTION public.korus_transicao_comercial() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF NOT ((OLD.estado='PENDENTE' AND NEW.estado IN ('APROVADA','REJEITADA'))
       OR (OLD.estado IN ('PENDENTE','APROVADA') AND NEW.estado='INVALIDADA'))
     OR (to_jsonb(OLD) - ARRAY['estado','decisao','decisor_id','decidida_em','autoaprovacao','justificativa_decisao','invalidada_em','motivo_invalidacao'])
        IS DISTINCT FROM
        (to_jsonb(NEW) - ARRAY['estado','decisao','decisor_id','decidida_em','autoaprovacao','justificativa_decisao','invalidada_em','motivo_invalidacao'])
     OR (NEW.estado='INVALIDADA' AND
       (OLD.decisao,OLD.decisor_id,OLD.decidida_em,OLD.autoaprovacao,OLD.justificativa_decisao)
       IS DISTINCT FROM (NEW.decisao,NEW.decisor_id,NEW.decidida_em,NEW.autoaprovacao,NEW.justificativa_decisao)) THEN
    RAISE EXCEPTION 'Transição comercial inválida' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_transicao_comercial() FROM PUBLIC;
CREATE TRIGGER transicao_comercial BEFORE UPDATE ON public.aprovacoes_comerciais_venda
  FOR EACH ROW EXECUTE FUNCTION public.korus_transicao_comercial();

ALTER TABLE public.politicas_comerciais_venda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.politicas_comerciais_venda FORCE ROW LEVEL SECURITY;
ALTER TABLE public.aprovacoes_comerciais_venda ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aprovacoes_comerciais_venda FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.politicas_comerciais_venda,public.aprovacoes_comerciais_venda FROM PUBLIC,korus_runtime;
CREATE POLICY migrator ON public.politicas_comerciais_venda TO korus_migrator USING(true) WITH CHECK(true);
CREATE POLICY migrator ON public.aprovacoes_comerciais_venda TO korus_migrator USING(true) WITH CHECK(true);
CREATE POLICY escopo ON public.politicas_comerciais_venda AS RESTRICTIVE TO korus_runtime USING (
  empresa_id=nullif(current_setting('app.current_empresa_id',true),'')::uuid
  AND (filial_id IS NULL OR filial_id=nullif(current_setting('app.current_filial_id',true),'')::uuid)
  AND current_setting('app.current_access',true)='READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido()
);
CREATE POLICY leitura ON public.politicas_comerciais_venda FOR SELECT TO korus_runtime USING(true);
CREATE POLICY configurar ON public.politicas_comerciais_venda FOR INSERT TO korus_runtime WITH CHECK (
  current_setting('app.current_perfil',true)='ADMINISTRADOR'
  AND usuario_id=nullif(current_setting('app.current_usuario_id',true),'')::uuid
);
GRANT SELECT,INSERT ON public.politicas_comerciais_venda TO korus_runtime;

CREATE POLICY escopo ON public.aprovacoes_comerciais_venda AS RESTRICTIVE TO korus_runtime USING (
  empresa_id=nullif(current_setting('app.current_empresa_id',true),'')::uuid
  AND filial_id=nullif(current_setting('app.current_filial_id',true),'')::uuid
  AND current_setting('app.current_access',true)='READ_WRITE'
  AND current_setting('app.current_perfil',true) IN ('ADMINISTRADOR','OPERACIONAL')
  AND public.korus_authorization_contexto_atual_valido()
);
CREATE POLICY leitura ON public.aprovacoes_comerciais_venda FOR SELECT TO korus_runtime USING(true);

-- A venda pode ser consultada na filial. Os textos livres pertencem somente à fila administrativa.
GRANT SELECT(id,empresa_id,filial_id,venda_id,versao_venda,versao_comercial,fotografia,hash,politica_id,
  versao_politica,estado,solicitada_em,solicitante_id,decisao,decisor_id,autoaprovacao,decidida_em,
  invalidada_em,motivo_invalidacao) ON public.aprovacoes_comerciais_venda TO korus_runtime;
CREATE VIEW public.justificativas_fila_comercial WITH (security_barrier=true) AS
  SELECT id,justificativa,justificativa_decisao FROM public.aprovacoes_comerciais_venda
  WHERE empresa_id=nullif(current_setting('app.current_empresa_id',true),'')::uuid
    AND filial_id=nullif(current_setting('app.current_filial_id',true),'')::uuid
    AND current_setting('app.current_perfil',true)='ADMINISTRADOR'
    AND current_setting('app.current_access',true)='READ_WRITE'
    AND public.korus_authorization_contexto_atual_valido();
REVOKE ALL ON public.justificativas_fila_comercial FROM PUBLIC,korus_runtime;
GRANT SELECT ON public.justificativas_fila_comercial TO korus_runtime;
GRANT INSERT, UPDATE(estado,decisor_id,decisao,justificativa_decisao,autoaprovacao,
  decidida_em,invalidada_em,motivo_invalidacao) ON public.aprovacoes_comerciais_venda TO korus_runtime;
CREATE POLICY solicitar ON public.aprovacoes_comerciais_venda FOR INSERT TO korus_runtime WITH CHECK (
  estado='PENDENTE' AND solicitante_id=nullif(current_setting('app.current_usuario_id',true),'')::uuid
  AND public.korus_carrinho_editavel(venda_id)
  AND EXISTS (SELECT FROM public.vendas v WHERE v.id=venda_id AND v.versao=versao_venda
    AND v.versao_comercial=aprovacoes_comerciais_venda.versao_comercial)
  AND (politica_id IS NULL OR EXISTS (SELECT FROM public.politicas_comerciais_venda p WHERE p.id=politica_id))
);
CREATE POLICY resolver ON public.aprovacoes_comerciais_venda FOR UPDATE TO korus_runtime
  USING (estado IN ('PENDENTE','APROVADA') AND public.korus_carrinho_editavel(venda_id))
  WITH CHECK (estado='INVALIDADA' OR (current_setting('app.current_perfil',true)='ADMINISTRADOR'
    AND decisor_id=nullif(current_setting('app.current_usuario_id',true),'')::uuid));

-- Após o lock da chave, detectar colisão entre famílias mesmo em outra filial.
-- Não devolver dados de recibos nem aceitar empresa da aplicação.
CREATE FUNCTION public.korus_colisao_venda(chave_alvo uuid, familia text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE empresa uuid := nullif(current_setting('app.current_empresa_id',true),'')::uuid;
BEGIN
  IF current_setting('app.current_access',true) IS DISTINCT FROM 'READ_WRITE'
    OR public.korus_authorization_contexto_atual_valido() IS NOT TRUE THEN RETURN true; END IF;
  RETURN (familia <> 'VENDA' AND EXISTS (SELECT FROM public.chaves_vendas WHERE empresa_id=empresa AND chave_idempotencia=chave_alvo))
    OR (familia <> 'RESERVA' AND EXISTS (SELECT FROM public.politicas_reserva WHERE empresa_id=empresa AND chave=chave_alvo))
    OR (familia <> 'COMERCIAL' AND EXISTS (SELECT FROM public.politicas_comerciais_venda WHERE empresa_id=empresa AND chave=chave_alvo));
END $$;
REVOKE ALL ON FUNCTION public.korus_colisao_venda(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_colisao_venda(uuid,text) TO korus_runtime;

CREATE OR REPLACE FUNCTION public.korus_expirar_proxima_venda() RETURNS boolean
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
  WITH invalidadas AS (
    UPDATE public.aprovacoes_comerciais_venda
    SET estado='INVALIDADA',invalidada_em=instante,motivo_invalidacao='EXPIRACAO'
    WHERE empresa_id=alvo.empresa_id AND filial_id=alvo.filial_id AND venda_id=alvo.id
      AND estado IN ('PENDENTE','APROVADA') RETURNING id
  )
  INSERT INTO public.eventos_auditoria(id,ator_tipo,ator_identificador_tecnico,ocorrido_em,acao,entidade,
    entidade_id,resultado,escopo,empresa_id,filial_id,antes,depois)
  SELECT gen_random_uuid(),'SISTEMA','korus.vendas.expiracao',instante,'INVALIDAR_APROVACAO','VENDA',alvo.id,
    'SUCESSO','OPERACIONAL',alvo.empresa_id,alvo.filial_id,
    jsonb_build_object('aprovacaoId',id),jsonb_build_object('motivo','EXPIRACAO') FROM invalidadas;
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
