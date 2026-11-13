BEGIN;

-- A publicação administrativa é permitida a qualquer operacional da filial ativa.
-- As políticas anteriores continuam cobrindo o Administrador.
DROP POLICY ordens_servico_propostas_insert_tecnico_atribuido ON public.ordens_servico_propostas;
DROP POLICY ordens_servico_proposta_itens_insert_tecnico_atribuido ON public.ordens_servico_proposta_itens;
DROP POLICY ordens_servico_propostas_publicar_tecnico_atribuido ON public.ordens_servico_propostas;

CREATE POLICY ordens_servico_propostas_insert_operacional
ON public.ordens_servico_propostas FOR INSERT TO korus_runtime
WITH CHECK (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND publicada_por = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
  AND situacao = 'RASCUNHO'
  AND taxa_diagnostico IS NULL
  AND taxa_diagnostico_autorizada_previamente IS NULL
  AND current_setting('app.current_perfil', true) = 'OPERACIONAL'
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido()
);

CREATE POLICY ordens_servico_proposta_itens_insert_operacional
ON public.ordens_servico_proposta_itens FOR INSERT TO korus_runtime
WITH CHECK (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND current_setting('app.current_perfil', true) = 'OPERACIONAL'
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido()
);

CREATE POLICY ordens_servico_propostas_publicar_operacional
ON public.ordens_servico_propostas FOR UPDATE TO korus_runtime
USING (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND publicada_por = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
  AND situacao = 'RASCUNHO'
  AND current_setting('app.current_perfil', true) = 'OPERACIONAL'
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido()
)
WITH CHECK (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND publicada_por = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
  AND situacao = 'AGUARDANDO_DECISAO'
  AND current_setting('app.current_perfil', true) = 'OPERACIONAL'
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido()
);

ALTER POLICY os_proposta_substituir ON public.ordens_servico_propostas
USING (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND situacao IN ('AGUARDANDO_DECISAO', 'AUTORIZADA')
  AND current_setting('app.current_perfil', true) IN ('ADMINISTRADOR', 'OPERACIONAL')
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido()
)
WITH CHECK (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND situacao = 'SUBSTITUIDA'
  AND current_setting('app.current_perfil', true) IN ('ADMINISTRADOR', 'OPERACIONAL')
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido()
);

CREATE POLICY ordens_servico_update_publicacao_operacional
ON public.ordens_servico FOR UPDATE TO korus_runtime
USING (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND situacao IN ('RECEBIDA', 'EM_DIAGNOSTICO', 'AGUARDANDO_DECISAO', 'AUTORIZADA', 'EM_EXECUCAO')
  AND current_setting('app.current_perfil', true) = 'OPERACIONAL'
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido()
)
WITH CHECK (
  empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
  AND filial_id = NULLIF(current_setting('app.current_filial_id', true), '')::UUID
  AND situacao = 'AGUARDANDO_DECISAO'
  AND current_setting('app.current_perfil', true) = 'OPERACIONAL'
  AND current_setting('app.current_access', true) = 'READ_WRITE'
  AND public.korus_authorization_contexto_atual_valido()
);

-- O gatilho conserva a restrição do técnico para diagnóstico, execução e custódia.
CREATE OR REPLACE FUNCTION public.korus_os_limitar_transicao_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
  perfil TEXT := current_setting('app.current_perfil', true);
  usuario UUID := NULLIF(current_setting('app.current_usuario_id', true), '')::UUID;
  autorizado BOOLEAN;
  autorizado_proposta BOOLEAN;
BEGIN
  IF current_user <> 'korus_runtime' THEN RETURN NEW; END IF;
  IF NEW.situacao IS NOT DISTINCT FROM OLD.situacao
     AND NEW.motivo_encerramento IS NOT DISTINCT FROM OLD.motivo_encerramento THEN
    IF NEW.tecnico_usuario_id IS DISTINCT FROM OLD.tecnico_usuario_id
       OR NEW.tecnico_atribuido_por IS DISTINCT FROM OLD.tecnico_atribuido_por
       OR NEW.tecnico_atribuido_em IS DISTINCT FROM OLD.tecnico_atribuido_em THEN
      RETURN NEW;
    END IF;
    IF OLD.situacao = 'AGUARDANDO_DECISAO'
       AND NEW.situacao = 'AGUARDANDO_DECISAO'
       AND EXISTS (
         SELECT 1 FROM public.ordens_servico_propostas p
         WHERE p.os_id = OLD.id AND p.empresa_id = OLD.empresa_id
           AND p.filial_id = OLD.filial_id AND p.situacao = 'SUBSTITUIDA'
           AND p.xmin::TEXT = xid_atual
           AND p.numero_versao = (
             SELECT max(numero_versao)
             FROM public.ordens_servico_propostas
             WHERE os_id = OLD.id
           )
       ) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'transição exige comando autorizado e auditado'
        USING ERRCODE = '23514';
  END IF;
  IF NEW.motivo_encerramento IS DISTINCT FROM OLD.motivo_encerramento
     OR NOT public.korus_authorization_contexto_atual_valido() THEN
    RAISE EXCEPTION 'transição exige comando autorizado e auditado'
        USING ERRCODE = '23514';
  END IF;

  autorizado_proposta := perfil IN ('ADMINISTRADOR', 'OPERACIONAL');
  autorizado := perfil = 'ADMINISTRADOR'
    OR (perfil = 'OPERACIONAL' AND OLD.tecnico_usuario_id = usuario);

  IF NOT (
    (OLD.situacao IN ('RECEBIDA', 'EM_DIAGNOSTICO')
      AND NEW.situacao = 'AGUARDANDO_DECISAO'
      AND EXISTS (SELECT 1 FROM public.ordens_servico_propostas p
        WHERE p.os_id = OLD.id AND p.empresa_id = OLD.empresa_id
          AND p.filial_id = OLD.filial_id AND p.numero_versao = 1
          AND p.situacao = 'AGUARDANDO_DECISAO'
          AND p.xmin::TEXT = xid_atual)
      AND autorizado_proposta)
    OR (OLD.situacao IN ('AGUARDANDO_DECISAO', 'AUTORIZADA', 'EM_EXECUCAO')
      AND NEW.situacao = 'AGUARDANDO_DECISAO'
      AND EXISTS (SELECT 1 FROM public.ordens_servico_propostas p
        WHERE p.os_id = OLD.id AND p.empresa_id = OLD.empresa_id
          AND p.filial_id = OLD.filial_id AND p.situacao = 'SUBSTITUIDA'
          AND p.xmin::TEXT = xid_atual
          AND p.numero_versao = (SELECT max(numero_versao)
            FROM public.ordens_servico_propostas WHERE os_id = OLD.id))
      AND autorizado_proposta)
    OR (OLD.situacao = 'RECEBIDA' AND NEW.situacao = 'EM_DIAGNOSTICO'
      AND autorizado)
    OR (OLD.situacao = 'AUTORIZADA' AND NEW.situacao = 'EM_EXECUCAO'
      AND autorizado)
    OR (OLD.situacao IN ('AUTORIZADA', 'EM_EXECUCAO')
      AND NEW.situacao = 'EM_TERCEIRO' AND autorizado
      AND EXISTS (SELECT 1 FROM public.ordens_servico_custodia_terceiros e
        WHERE e.os_id = OLD.id AND e.tipo = 'SAIDA_TERCEIRO'
          AND e.xmin::TEXT = xid_atual))
    OR (OLD.situacao = 'EM_TERCEIRO' AND NEW.situacao = 'EM_EXECUCAO'
      AND autorizado
      AND EXISTS (SELECT 1 FROM public.ordens_servico_custodia_terceiros e
        WHERE e.os_id = OLD.id AND e.tipo = 'RETORNO_FILIAL'
          AND e.xmin::TEXT = xid_atual))
  ) THEN
    RAISE EXCEPTION 'transição exige comando autorizado e auditado'
        USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.korus_os_limitar_transicao_runtime() FROM PUBLIC, korus_runtime;

ALTER TABLE public.ordens_servico_custodia_terceiros
  ADD CONSTRAINT os_custodia_retorno_conferencia_check
  CHECK (tipo <> 'RETORNO_FILIAL' OR
    (observacao IS NOT NULL AND btrim(observacao) <> '')) NOT VALID;

COMMIT;
