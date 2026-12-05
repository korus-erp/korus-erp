BEGIN;
ALTER TABLE public.ordens_servico_anexos
 ADD COLUMN compressao_com_perdas boolean NOT NULL DEFAULT false,
 ALTER COLUMN revisar_em DROP NOT NULL,
 ADD CONSTRAINT os_anexos_hashes CHECK (sha ~ '^[0-9a-f]{64}$' AND sha_original ~ '^[0-9a-f]{64}$'),
 ADD CONSTRAINT os_anexos_dimensoes CHECK (
  (mime='application/pdf' AND largura IS NULL AND altura IS NULL AND NOT compressao_com_perdas)
  OR (mime<>'application/pdf' AND largura IS NOT NULL AND altura IS NOT NULL
   AND largura BETWEEN 1 AND 12000 AND altura BETWEEN 1 AND 12000 AND largura::bigint*altura<=25000000)),
 ADD CONSTRAINT os_anexos_perdas CHECK (NOT compressao_com_perdas OR mime='image/jpeg'),
 ADD CONSTRAINT os_anexos_justificativa CHECK (justificativa IS NULL OR length(justificativa)<=500);
CREATE INDEX os_anexos_autor ON public.ordens_servico_anexos(autor_id);
CREATE INDEX os_anexos_excluido_por ON public.ordens_servico_anexos(excluido_por);
DROP INDEX public.os_anexos_revisar;
CREATE INDEX os_anexos_revisar ON public.ordens_servico_anexos(revisar_em)
 WHERE revisar_em IS NOT NULL AND estado NOT IN ('ATIVO','EXCLUIDO');
DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='public.ordens_servico_anexos'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%object_key%' LOOP
  EXECUTE format('ALTER TABLE public.ordens_servico_anexos DROP CONSTRAINT %I',c.conname);
 END LOOP;
END $$;
ALTER TABLE public.ordens_servico_anexos ADD CONSTRAINT os_anexos_chave CHECK (
 regexp_replace(object_key,'^development/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/','') =
 'tenants/'||empresa_id::text||'/branches/'||filial_id::text||'/service-orders/'||os_id::text||'/attachments/'||id::text||'.'||
 CASE mime WHEN 'image/jpeg' THEN 'jpg' WHEN 'image/png' THEN 'png' WHEN 'image/webp' THEN 'webp' ELSE 'pdf' END);

CREATE FUNCTION public.korus_anexo_transicao() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE situacao_os text; usuario uuid := nullif(current_setting('app.current_usuario_id',true),'')::uuid;
BEGIN
 IF current_user <> 'korus_runtime' THEN RETURN NEW; END IF;
 SELECT situacao INTO situacao_os FROM public.ordens_servico WHERE id=NEW.os_id;
 IF situacao_os IS DISTINCT FROM 'ENCERRADA' THEN
  SELECT situacao INTO situacao_os FROM public.ordens_servico WHERE id=NEW.os_id FOR UPDATE;
 END IF;
 IF situacao_os IS NULL THEN RAISE EXCEPTION 'OS inacessível' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.estado<>'PENDENTE_UPLOAD' OR NEW.autor_id IS DISTINCT FROM usuario
   OR NEW.etag IS NOT NULL OR NEW.limpeza_token IS NOT NULL OR NEW.excluido_por IS NOT NULL
   OR NEW.justificativa IS NOT NULL OR NEW.excluido_em IS NOT NULL THEN
   RAISE EXCEPTION 'reserva inválida' USING ERRCODE='23514';
  END IF;
  NEW.criado_em := clock_timestamp(); NEW.revisar_em := clock_timestamp()+interval '10 minutes';
 ELSE
  IF NOT ((OLD.estado='PENDENTE_UPLOAD' AND NEW.estado IN ('ATIVO','LIMPANDO_UPLOAD'))
   OR (OLD.estado='ATIVO' AND NEW.estado='PENDENTE_EXCLUSAO')
   OR (OLD.estado='PENDENTE_EXCLUSAO' AND NEW.estado='EXCLUIDO')) THEN
   RAISE EXCEPTION 'transição inválida' USING ERRCODE='23514';
  END IF;
  IF OLD.estado<>'ATIVO' AND (NEW.excluido_por IS DISTINCT FROM OLD.excluido_por
   OR NEW.justificativa IS DISTINCT FROM OLD.justificativa) THEN
   RAISE EXCEPTION 'autoria imutável' USING ERRCODE='23514';
  END IF;
  IF OLD.estado<>'PENDENTE_UPLOAD' AND NEW.etag IS DISTINCT FROM OLD.etag THEN
   RAISE EXCEPTION 'versão imutável' USING ERRCODE='23514';
  END IF;
  IF OLD.estado='PENDENTE_UPLOAD' AND NEW.autor_id IS DISTINCT FROM usuario THEN
   RAISE EXCEPTION 'autor inválido' USING ERRCODE='23514';
  END IF;
  IF NEW.estado='PENDENTE_EXCLUSAO' AND (NEW.excluido_por IS DISTINCT FROM usuario
   OR (situacao_os='ENCERRADA' AND current_setting('app.current_perfil',true)<>'ADMINISTRADOR')) THEN
   RAISE EXCEPTION 'exclusão não autorizada' USING ERRCODE='23514';
  END IF;
  IF NEW.estado='LIMPANDO_UPLOAD' THEN NEW.revisar_em := OLD.revisar_em; END IF;
  IF NEW.estado='PENDENTE_EXCLUSAO' THEN NEW.revisar_em := clock_timestamp()+interval '5 minutes'; END IF;
  IF NEW.estado='EXCLUIDO' THEN
   IF OLD.limpeza_token IS NOT NULL THEN RAISE EXCEPTION 'limpeza em execução' USING ERRCODE='23514'; END IF;
   NEW.excluido_em := clock_timestamp(); NEW.revisar_em := NULL;
  END IF;
 END IF;
 IF (TG_OP='INSERT' OR NEW.estado='ATIVO') AND situacao_os='ENCERRADA' THEN
  RAISE EXCEPTION 'OS encerrada' USING ERRCODE='23514';
 END IF;
 IF NOT public.korus_authorization_contexto_atual_valido() THEN
  RAISE EXCEPTION 'vínculo inválido' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.korus_anexo_transicao() FROM PUBLIC,korus_runtime;
CREATE TRIGGER os_anexo_transicao BEFORE INSERT OR UPDATE ON public.ordens_servico_anexos
 FOR EACH ROW EXECUTE FUNCTION public.korus_anexo_transicao();

CREATE FUNCTION public.korus_anexo_auditoria_commit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE acao_esperada text;
BEGIN
 IF session_user<>'korus_runtime' OR NEW.estado=OLD.estado THEN RETURN NULL; END IF;
 acao_esperada := CASE NEW.estado WHEN 'ATIVO' THEN 'ANEXO_ADICIONADO'
  WHEN 'PENDENTE_EXCLUSAO' THEN 'ANEXO_EXCLUSAO_SOLICITADA' WHEN 'EXCLUIDO' THEN 'ANEXO_EXCLUIDO' ELSE NULL END;
 IF acao_esperada IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM public.eventos_auditoria e WHERE e.entidade='OS_ANEXO' AND e.entidade_id=NEW.id
  AND e.acao=acao_esperada AND e.empresa_id=NEW.empresa_id AND e.filial_id=NEW.filial_id
  AND e.resultado='SUCESSO' AND e.escopo='OPERACIONAL'
  AND e.antes=to_jsonb(OLD.estado) AND e.depois=jsonb_build_object('osId',NEW.os_id,'estado',NEW.estado)
  AND ((e.ator_tipo='USUARIO' AND e.ator_usuario_id=nullif(current_setting('app.current_usuario_id',true),'')::uuid)
   OR (NEW.estado='EXCLUIDO' AND e.ator_tipo='SISTEMA' AND e.ator_identificador_tecnico='korus.os.anexos'))
  AND e.xmin::text=(txid_current()%4294967296)::text
 ) THEN RAISE EXCEPTION 'auditoria obrigatória' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_anexo_auditoria_commit() FROM PUBLIC,korus_runtime;
CREATE CONSTRAINT TRIGGER os_anexo_auditoria_commit AFTER UPDATE ON public.ordens_servico_anexos
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.korus_anexo_auditoria_commit();
CREATE UNIQUE INDEX os_anexo_evento_unico ON public.eventos_auditoria(entidade_id,acao)
 WHERE entidade='OS_ANEXO' AND acao IN ('ANEXO_ADICIONADO','ANEXO_EXCLUSAO_SOLICITADA','ANEXO_EXCLUIDO');
CREATE FUNCTION public.korus_anexo_evento_commit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE estado_esperado text;
BEGIN
 IF session_user<>'korus_runtime' THEN RETURN NULL; END IF;
 estado_esperado := CASE NEW.acao WHEN 'ANEXO_ADICIONADO' THEN 'ATIVO'
  WHEN 'ANEXO_EXCLUSAO_SOLICITADA' THEN 'PENDENTE_EXCLUSAO' WHEN 'ANEXO_EXCLUIDO' THEN 'EXCLUIDO' END;
 IF NOT EXISTS (SELECT 1 FROM public.ordens_servico_anexos a WHERE a.id=NEW.entidade_id
  AND a.empresa_id=NEW.empresa_id AND a.filial_id=NEW.filial_id AND a.estado=estado_esperado
  AND a.xmin::text=(txid_current()%4294967296)::text) THEN
  RAISE EXCEPTION 'evento sem mutação correspondente' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.korus_anexo_evento_commit() FROM PUBLIC,korus_runtime;
CREATE CONSTRAINT TRIGGER os_anexo_evento_commit AFTER INSERT ON public.eventos_auditoria
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.entidade='OS_ANEXO' AND NEW.acao IN ('ANEXO_ADICIONADO','ANEXO_EXCLUSAO_SOLICITADA','ANEXO_EXCLUIDO'))
 EXECUTE FUNCTION public.korus_anexo_evento_commit();

DROP FUNCTION public.korus_anexos_limpeza();
CREATE FUNCTION public.korus_anexos_limpeza(prefixo text DEFAULT '') RETURNS TABLE(id uuid,object_key text,token uuid)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 WITH lote AS (SELECT a.id FROM public.ordens_servico_anexos a
  WHERE a.revisar_em<=clock_timestamp() AND a.estado IN ('PENDENTE_UPLOAD','LIMPANDO_UPLOAD','FALHA_UPLOAD','PENDENTE_EXCLUSAO')
  AND starts_with(a.object_key,prefixo)
  AND ((prefixo='' AND starts_with(a.object_key,'tenants/')) OR prefixo ~ '^development/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/$')
  ORDER BY (a.estado='PENDENTE_EXCLUSAO') DESC,(a.estado='LIMPANDO_UPLOAD') DESC,a.revisar_em LIMIT 8 FOR UPDATE SKIP LOCKED)
 UPDATE public.ordens_servico_anexos a SET estado=CASE WHEN a.estado='PENDENTE_UPLOAD' THEN 'LIMPANDO_UPLOAD' ELSE a.estado END,
  limpeza_token=gen_random_uuid(),revisar_em=clock_timestamp()+interval '5 minutes'
 FROM lote WHERE a.id=lote.id RETURNING a.id,a.object_key,a.limpeza_token
$$;
CREATE OR REPLACE FUNCTION public.korus_anexo_limpo(alvo uuid,token uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE item public.ordens_servico_anexos%ROWTYPE;
BEGIN
 UPDATE public.ordens_servico_anexos SET estado='EXCLUIDO',excluido_em=clock_timestamp(),revisar_em=NULL
 WHERE id=alvo AND limpeza_token=token AND estado='PENDENTE_EXCLUSAO' RETURNING * INTO item;
 IF FOUND THEN
  INSERT INTO public.eventos_auditoria(id,ator_tipo,ator_identificador_tecnico,acao,entidade,entidade_id,resultado,escopo,empresa_id,filial_id,antes,depois)
  VALUES(gen_random_uuid(),'SISTEMA','korus.os.anexos','ANEXO_EXCLUIDO','OS_ANEXO',alvo,'SUCESSO','OPERACIONAL',item.empresa_id,item.filial_id,
   to_jsonb('PENDENTE_EXCLUSAO'::text),jsonb_build_object('osId',item.os_id,'estado','EXCLUIDO'));
 ELSE
  -- One delayed confirmation catches late PUTs; confirmed rows leave the queue.
  UPDATE public.ordens_servico_anexos SET revisar_em=CASE WHEN estado='FALHA_UPLOAD' THEN NULL ELSE clock_timestamp()+interval '10 minutes' END,
   estado='FALHA_UPLOAD'
  WHERE id=alvo AND limpeza_token=token AND estado IN ('LIMPANDO_UPLOAD','FALHA_UPLOAD');
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.korus_anexos_limpeza(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_anexos_limpeza(text) TO korus_runtime;
COMMIT;
