BEGIN;
CREATE TABLE public.trocas_email (
  usuario_id uuid PRIMARY KEY REFERENCES public.usuarios(id),
  novo_email text NOT NULL,
  criada_em timestamptz(3) NOT NULL,
  expira_em timestamptz(3) NOT NULL,
  tentativas integer NOT NULL DEFAULT 0 CHECK (tentativas BETWEEN 0 AND 5),
  entrega_id uuid UNIQUE,
  proxima_entrega timestamptz(3) NOT NULL,
  hash_atual text CHECK (hash_atual ~ '^[0-9a-f]{64}$'),
  hash_novo text CHECK (hash_novo ~ '^[0-9a-f]{64}$'),
  enviada boolean NOT NULL DEFAULT false
);
ALTER TABLE public.trocas_email ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trocas_email FORCE ROW LEVEL SECURITY;
CREATE POLICY troca_migrador ON public.trocas_email TO korus_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON public.trocas_email FROM PUBLIC, korus_runtime;

-- Each command acquires the auth user/session locks and rechecks tenant eligibility.
CREATE FUNCTION public.korus_conta_titular(sessao text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE titular uuid;
BEGIN
  SELECT usuario_id INTO titular FROM public.korus_auth_validar(sessao,false);
  IF titular IS NOT NULL AND public.korus_recuperacao_elegivel(titular) THEN RETURN titular; END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION public.korus_conta_ler(sessao text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE titular uuid := public.korus_conta_titular(sessao);
BEGIN
  RETURN (SELECT jsonb_build_object('nome',u.nome,'email',u.email,'pendente',
    EXISTS(SELECT 1 FROM public.trocas_email t WHERE t.usuario_id=u.id AND t.expira_em>clock_timestamp() AND t.tentativas<5))
    FROM public.usuarios u WHERE u.id=titular);
END $$;

CREATE FUNCTION public.korus_conta_auditar(titular uuid, acao text, antes jsonb, depois jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  INSERT INTO public.eventos_auditoria(id,ator_tipo,ator_usuario_id,acao,entidade,entidade_id,resultado,escopo,empresa_id,filial_id,antes,depois)
  SELECT gen_random_uuid(),'USUARIO',u.id,$2,'USUARIO',u.id,'SUCESSO',
    CASE WHEN u.perfil='OPERACIONAL' THEN 'OPERACIONAL' ELSE 'ADMINISTRATIVO' END,u.empresa_id,u.filial_id,$3,$4
    FROM public.usuarios u WHERE u.id=$1;
$$;

CREATE FUNCTION public.korus_conta_nome(sessao text, novo text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE titular uuid := public.korus_conta_titular(sessao); anterior text;
BEGIN
  IF titular IS NULL THEN RETURN 401; END IF;
  IF novo IS NULL OR length(btrim(novo)) NOT BETWEEN 1 AND 200 THEN RETURN 400; END IF;
  SELECT nome INTO anterior FROM public.usuarios WHERE id=titular;
  IF anterior <> novo THEN
    UPDATE public.usuarios SET nome=novo,updated_at=clock_timestamp() WHERE id=titular;
    PERFORM public.korus_conta_auditar(titular,'ALTERAR_PROPRIO_NOME',jsonb_build_object('nome',anterior),jsonb_build_object('nome',novo));
  END IF;
  RETURN 200;
END $$;

CREATE FUNCTION public.korus_conta_senha(sessao text, revisao uuid, novo_hash text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE titular uuid := public.korus_conta_titular(sessao);
BEGIN
  IF titular IS NULL THEN RETURN 401; END IF;
  IF novo_hash IS NULL OR novo_hash !~ '^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$' THEN RETURN 400; END IF;
  UPDATE public.usuario_credenciais SET senha_hash=novo_hash, atualizada_em=clock_timestamp() WHERE usuario_id=titular AND versao=revisao;
  IF NOT FOUND THEN RETURN 409; END IF;
  UPDATE public.sessoes SET revoked_at=clock_timestamp() WHERE usuario_id=titular AND revoked_at IS NULL;
  PERFORM public.korus_conta_auditar(titular,'ALTERAR_PROPRIA_SENHA',NULL,NULL);
  RETURN 204;
END $$;

CREATE FUNCTION public.korus_conta_solicitar(sessao text, revisao uuid, novo text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE titular uuid := public.korus_conta_titular(sessao); agora timestamptz := clock_timestamp();
BEGIN
  IF titular IS NULL THEN RETURN 401; END IF;
  PERFORM 1 FROM public.usuario_credenciais WHERE usuario_id=titular AND versao=revisao FOR SHARE;
  IF NOT FOUND THEN RETURN 409; END IF;
  IF novo IS NULL OR length(novo)>254 OR novo !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$'
    OR novo=(SELECT email FROM public.usuarios WHERE id=titular) THEN RETURN 400; END IF;
  IF EXISTS(SELECT 1 FROM public.trocas_email WHERE usuario_id=titular AND criada_em>agora-interval '1 minute') THEN RETURN 429; END IF;
  DELETE FROM public.trocas_email WHERE usuario_id=titular;
  INSERT INTO public.trocas_email(usuario_id,novo_email,criada_em,expira_em,proxima_entrega)
    VALUES(titular,novo,agora,agora+interval '30 minutes',agora);
  PERFORM public.korus_conta_auditar(titular,'SOLICITAR_TROCA_EMAIL',NULL,NULL);
  RETURN 202;
END $$;

CREATE FUNCTION public.korus_conta_auditar_entrega(titular uuid, acao text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  INSERT INTO public.eventos_auditoria(id,ator_tipo,ator_identificador_tecnico,acao,entidade,entidade_id,resultado,escopo,empresa_id,filial_id)
  SELECT gen_random_uuid(),'SISTEMA','korus.conta.smtp',$2,'USUARIO',u.id,'SUCESSO',
    CASE WHEN u.perfil='OPERACIONAL' THEN 'OPERACIONAL' ELSE 'ADMINISTRATIVO' END,u.empresa_id,u.filial_id
    FROM public.usuarios u WHERE u.id=$1;
$$;

-- Claim one recoverable pair. On worker crash or partial SMTP failure the next
-- attempt rotates BOTH proofs. A late acknowledgement cannot validate a new pair.
CREATE FUNCTION public.korus_conta_reservar(atual text, novo text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE titular uuid; entrega uuid := gen_random_uuid(); destino text;
BEGIN
  IF atual IS NULL OR novo IS NULL OR atual=novo OR atual !~ '^[0-9a-f]{64}$' OR novo !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
  SELECT u.id INTO titular FROM public.usuarios u JOIN public.trocas_email t ON u.id=t.usuario_id
    WHERE NOT t.enviada AND t.expira_em>clock_timestamp() AND t.proxima_entrega<=clock_timestamp() AND t.tentativas<5
    ORDER BY t.proxima_entrega LIMIT 1 FOR UPDATE OF u SKIP LOCKED;
  IF titular IS NULL OR NOT public.korus_recuperacao_elegivel(titular) THEN RETURN NULL; END IF;
  UPDATE public.trocas_email SET entrega_id=entrega,hash_atual=atual,hash_novo=novo,proxima_entrega=clock_timestamp()+interval '1 minute'
    WHERE usuario_id=titular AND NOT enviada AND expira_em>clock_timestamp() AND proxima_entrega<=clock_timestamp()
    RETURNING novo_email INTO destino;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM public.korus_conta_auditar_entrega(titular,'INICIAR_ENVIO_TROCA_EMAIL');
  RETURN jsonb_build_object('id',entrega,'atual',(SELECT email FROM public.usuarios WHERE id=titular),'novo',destino);
END $$;

CREATE FUNCTION public.korus_conta_entregue(entrega uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE titular uuid;
BEGIN
  SELECT u.id INTO titular FROM public.usuarios u JOIN public.trocas_email t ON t.usuario_id=u.id
    WHERE t.entrega_id=entrega FOR UPDATE OF u;
  UPDATE public.trocas_email SET enviada=true WHERE usuario_id=titular AND entrega_id=entrega AND NOT enviada AND expira_em>clock_timestamp();
  IF FOUND THEN PERFORM public.korus_conta_auditar_entrega(titular,'ENVIAR_CONFIRMACOES_EMAIL'); END IF;
END
$$;

CREATE FUNCTION public.korus_conta_confirmar(sessao text, atual text, novo text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE titular uuid := public.korus_conta_titular(sessao); pedido public.trocas_email%ROWTYPE; anterior text;
BEGIN
  IF titular IS NULL THEN RETURN 401; END IF;
  SELECT * INTO pedido FROM public.trocas_email WHERE usuario_id=titular FOR UPDATE;
  IF NOT FOUND OR pedido.expira_em<=clock_timestamp() OR pedido.tentativas>=5 OR NOT pedido.enviada THEN RETURN 400; END IF;
  IF atual IS DISTINCT FROM pedido.hash_atual OR novo IS DISTINCT FROM pedido.hash_novo THEN
    UPDATE public.trocas_email SET tentativas=tentativas+1 WHERE usuario_id=titular;
    RETURN 400;
  END IF;
  SELECT email INTO anterior FROM public.usuarios WHERE id=titular;
  BEGIN
    UPDATE public.usuarios SET email=pedido.novo_email,updated_at=clock_timestamp() WHERE id=titular;
  EXCEPTION WHEN unique_violation THEN
    UPDATE public.trocas_email SET tentativas=5 WHERE usuario_id=titular;
    RETURN 409;
  END;
  UPDATE public.sessoes SET revoked_at=clock_timestamp() WHERE usuario_id=titular AND revoked_at IS NULL;
  PERFORM public.korus_conta_auditar(titular,'ALTERAR_PROPRIO_EMAIL',
    jsonb_build_object('email',left(anterior,1)||'***'),jsonb_build_object('email',left(pedido.novo_email,1)||'***'));
  RETURN 204;
END $$;

CREATE FUNCTION public.korus_conta_invalidar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME='usuarios' THEN
    DELETE FROM public.trocas_email WHERE usuario_id=NEW.id;
    -- Any address change (including an administrative edit) invalidates a
    -- password verification performed against the previous login identifier.
    IF OLD.email IS DISTINCT FROM NEW.email THEN
      UPDATE public.usuario_credenciais SET atualizada_em=clock_timestamp() WHERE usuario_id=NEW.id;
    END IF;
  ELSIF TG_TABLE_NAME='empresas' THEN DELETE FROM public.trocas_email t USING public.usuarios u WHERE t.usuario_id=u.id AND u.empresa_id=NEW.id;
  ELSIF TG_TABLE_NAME='filiais' THEN DELETE FROM public.trocas_email t USING public.usuarios u WHERE t.usuario_id=u.id AND u.filial_id=NEW.id;
  ELSE DELETE FROM public.trocas_email WHERE usuario_id=COALESCE(NEW.usuario_id,OLD.usuario_id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER conta_invalidar_usuario AFTER UPDATE ON public.usuarios FOR EACH ROW WHEN
 ((OLD.email,OLD.perfil,OLD.estado,OLD.habilitada,OLD.empresa_id,OLD.filial_id) IS DISTINCT FROM
  (NEW.email,NEW.perfil,NEW.estado,NEW.habilitada,NEW.empresa_id,NEW.filial_id)) EXECUTE FUNCTION public.korus_conta_invalidar();
CREATE TRIGGER conta_invalidar_credencial AFTER INSERT OR UPDATE OR DELETE ON public.usuario_credenciais FOR EACH ROW EXECUTE FUNCTION public.korus_conta_invalidar();
CREATE TRIGGER conta_invalidar_empresa AFTER UPDATE ON public.empresas FOR EACH ROW WHEN
 (OLD.status IS DISTINCT FROM NEW.status AND NEW.status='BLOQUEADA') EXECUTE FUNCTION public.korus_conta_invalidar();
CREATE TRIGGER conta_invalidar_filial AFTER UPDATE ON public.filiais FOR EACH ROW WHEN
 (OLD.ativa AND NOT NEW.ativa) EXECUTE FUNCTION public.korus_conta_invalidar();

REVOKE ALL ON FUNCTION public.korus_conta_auditar_entrega(uuid,text),public.korus_conta_titular(text),public.korus_conta_auditar(uuid,text,jsonb,jsonb),public.korus_conta_invalidar(),
  public.korus_conta_ler(text),public.korus_conta_nome(text,text),public.korus_conta_senha(text,uuid,text),public.korus_conta_solicitar(text,uuid,text),
  public.korus_conta_confirmar(text,text,text),public.korus_conta_reservar(text,text),public.korus_conta_entregue(uuid) FROM PUBLIC,korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_conta_ler(text),public.korus_conta_nome(text,text),public.korus_conta_senha(text,uuid,text),
  public.korus_conta_solicitar(text,uuid,text),public.korus_conta_confirmar(text,text,text),public.korus_conta_reservar(text,text),public.korus_conta_entregue(uuid) TO korus_runtime;
COMMIT;
