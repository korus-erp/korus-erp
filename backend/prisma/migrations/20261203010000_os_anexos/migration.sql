BEGIN;
CREATE UNIQUE INDEX os_checklist_anexo_fk ON ordens_servico_checklist_itens (id, os_id, empresa_id, filial_id);
CREATE UNIQUE INDEX os_custodia_anexo_fk ON ordens_servico_custodia_eventos (id, os_id, empresa_id, filial_id);
CREATE UNIQUE INDEX os_terceiro_anexo_fk ON ordens_servico_custodia_terceiros (id, os_id, empresa_id, filial_id);
CREATE TABLE ordens_servico_anexos (
 id uuid PRIMARY KEY, empresa_id uuid NOT NULL, filial_id uuid NOT NULL, os_id uuid NOT NULL,
 etapa text NOT NULL CHECK (etapa IN ('RECEPCAO','DIAGNOSTICO','TERCEIRIZACAO','ENTREGA')),
 autor_id uuid NOT NULL REFERENCES usuarios(id), criado_em timestamptz(3) NOT NULL DEFAULT now(),
 chave_idempotencia uuid NOT NULL, vaga smallint NOT NULL CHECK (vaga BETWEEN 1 AND 15),
 checklist_id uuid, custodia_id uuid, custodia_terceiro_id uuid,
 mime_original text NOT NULL, mime text NOT NULL, tamanho_original integer NOT NULL,
 tamanho integer NOT NULL, sha_original varchar(64) NOT NULL, sha varchar(64) NOT NULL,
 largura integer, altura integer, object_key text UNIQUE NOT NULL,
 estado text NOT NULL DEFAULT 'PENDENTE_UPLOAD', etag varchar(160), limpeza_token uuid, revisar_em timestamptz(3) NOT NULL DEFAULT (now() + interval '10 minutes'),
 excluido_por uuid REFERENCES usuarios(id), justificativa text, excluido_em timestamptz(3),
 UNIQUE(os_id, chave_idempotencia),
 CHECK (mime IN ('image/jpeg','image/png','image/webp','application/pdf') AND mime_original IN ('image/jpeg','image/png','image/webp','application/pdf')),
 CHECK (object_key = 'tenants/' || empresa_id::text || '/branches/' || filial_id::text || '/service-orders/' || os_id::text || '/attachments/' || id::text || '.' ||
   CASE mime WHEN 'image/jpeg' THEN 'jpg' WHEN 'image/png' THEN 'png' WHEN 'image/webp' THEN 'webp' WHEN 'application/pdf' THEN 'pdf' END),
 CHECK (tamanho BETWEEN 1 AND 10000000 AND tamanho_original BETWEEN 1 AND 10000000),
 CHECK (estado <> 'ATIVO' OR length(coalesce(etag,'')) > 0),
 CHECK (estado IN ('PENDENTE_UPLOAD','ATIVO','LIMPANDO_UPLOAD','FALHA_UPLOAD','PENDENTE_EXCLUSAO','EXCLUIDO')),
 CHECK (num_nonnulls(custodia_id,custodia_terceiro_id) <= 1),
 CHECK ((estado IN ('PENDENTE_EXCLUSAO','EXCLUIDO')) = (excluido_por IS NOT NULL AND justificativa IS NOT NULL AND length(trim(justificativa)) BETWEEN 1 AND 500)),
 CHECK ((estado='EXCLUIDO') = (excluido_em IS NOT NULL)),
 FOREIGN KEY (os_id,empresa_id,filial_id) REFERENCES ordens_servico(id,empresa_id,filial_id),
 FOREIGN KEY (checklist_id,os_id,empresa_id,filial_id) REFERENCES ordens_servico_checklist_itens(id,os_id,empresa_id,filial_id),
 FOREIGN KEY (custodia_id,os_id,empresa_id,filial_id) REFERENCES ordens_servico_custodia_eventos(id,os_id,empresa_id,filial_id),
 FOREIGN KEY (custodia_terceiro_id,os_id,empresa_id,filial_id) REFERENCES ordens_servico_custodia_terceiros(id,os_id,empresa_id,filial_id)
);
CREATE UNIQUE INDEX os_anexos_vaga ON ordens_servico_anexos(os_id,vaga)
 WHERE estado NOT IN ('FALHA_UPLOAD','EXCLUIDO');
CREATE INDEX os_anexos_revisar ON ordens_servico_anexos(revisar_em) WHERE estado NOT IN ('ATIVO','EXCLUIDO');
ALTER TABLE ordens_servico_anexos ENABLE ROW LEVEL SECURITY;
ALTER TABLE ordens_servico_anexos FORCE ROW LEVEL SECURITY;
CREATE POLICY os_anexos_migrator ON ordens_servico_anexos TO korus_migrator USING(true) WITH CHECK(true);
CREATE POLICY os_anexos_filial ON ordens_servico_anexos TO korus_runtime USING (
 empresa_id = nullif(current_setting('app.current_empresa_id',true),'')::uuid AND
 filial_id = nullif(current_setting('app.current_filial_id',true),'')::uuid AND
 current_setting('app.current_access',true)='READ_WRITE' AND
 (SELECT public.korus_authorization_contexto_atual_valido())
);
REVOKE ALL ON ordens_servico_anexos FROM PUBLIC, korus_runtime;
GRANT SELECT, INSERT, UPDATE(estado,etag,revisar_em,excluido_por,justificativa,excluido_em) ON ordens_servico_anexos TO korus_runtime;

-- Maintenance can only obtain keys already marked for deletion or abandoned.
CREATE FUNCTION public.korus_anexos_limpeza() RETURNS TABLE(id uuid, object_key text, token uuid)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 WITH lote AS (SELECT a.id FROM public.ordens_servico_anexos a
   WHERE a.revisar_em<=clock_timestamp() AND a.estado IN ('PENDENTE_UPLOAD','LIMPANDO_UPLOAD','FALHA_UPLOAD','PENDENTE_EXCLUSAO')
   ORDER BY a.revisar_em LIMIT 8 FOR UPDATE SKIP LOCKED)
 UPDATE public.ordens_servico_anexos a SET
   estado=CASE WHEN a.estado='PENDENTE_UPLOAD' THEN 'LIMPANDO_UPLOAD' ELSE a.estado END,
   limpeza_token=gen_random_uuid(), revisar_em=clock_timestamp()+interval '5 minutes'
 FROM lote WHERE a.id=lote.id RETURNING a.id,a.object_key,a.limpeza_token
$$;
CREATE FUNCTION public.korus_anexo_limpo(alvo uuid, token uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE item public.ordens_servico_anexos%ROWTYPE;
BEGIN
 UPDATE public.ordens_servico_anexos SET estado='EXCLUIDO',excluido_em=clock_timestamp()
 WHERE id=alvo AND limpeza_token=token AND estado='PENDENTE_EXCLUSAO' RETURNING * INTO item;
 IF FOUND THEN
   INSERT INTO public.eventos_auditoria(id,ator_tipo,ator_identificador_tecnico,acao,entidade,entidade_id,resultado,escopo,empresa_id,filial_id,antes,depois)
   VALUES(gen_random_uuid(),'SISTEMA','korus.os.anexos','ANEXO_EXCLUIDO','OS_ANEXO',alvo,'SUCESSO','OPERACIONAL',item.empresa_id,item.filial_id,
     to_jsonb('PENDENTE_EXCLUSAO'::text),to_jsonb('EXCLUIDO'::text));
 ELSE
   UPDATE public.ordens_servico_anexos SET estado='FALHA_UPLOAD',revisar_em=clock_timestamp()+interval '1 day'
   WHERE id=alvo AND limpeza_token=token AND estado IN ('LIMPANDO_UPLOAD','FALHA_UPLOAD');
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.korus_anexos_limpeza(),public.korus_anexo_limpo(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_anexos_limpeza(),public.korus_anexo_limpo(uuid,uuid) TO korus_runtime;
COMMIT;
