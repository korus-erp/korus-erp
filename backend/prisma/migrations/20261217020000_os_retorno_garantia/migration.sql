ALTER TABLE public.ordens_servico
  ADD COLUMN garantia_prazo_dias INTEGER,
  ADD COLUMN os_origem_garantia_id UUID,
  ADD COLUMN os_raiz_garantia_id UUID,
  ADD COLUMN garantia_entregante TEXT,
  ADD COLUMN garantia_titularidade_divergente BOOLEAN,
  ADD COLUMN garantia_vigencia_na_entrada TEXT,
  ADD COLUMN garantia_decisao JSONB,
  ADD CONSTRAINT os_origem_garantia_fk
    FOREIGN KEY (os_origem_garantia_id, empresa_id, filial_id)
    REFERENCES public.ordens_servico(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT os_raiz_garantia_fk
    FOREIGN KEY (os_raiz_garantia_id, empresa_id, filial_id)
    REFERENCES public.ordens_servico(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT os_garantia_prazo_check
    CHECK (garantia_prazo_dias IS NULL OR (garantia_prazo_dias > 0 AND conclusao_em IS NOT NULL)),
  ADD CONSTRAINT os_retorno_garantia_check CHECK (
    (os_origem_garantia_id IS NULL AND os_raiz_garantia_id IS NULL
      AND garantia_entregante IS NULL AND garantia_titularidade_divergente IS NULL
      AND garantia_vigencia_na_entrada IS NULL AND garantia_decisao IS NULL)
    OR (os_origem_garantia_id IS NOT NULL AND os_origem_garantia_id <> id
      AND os_raiz_garantia_id IS NOT NULL AND os_raiz_garantia_id <> id
      AND garantia_entregante IS NOT NULL AND btrim(garantia_entregante) <> ''
      AND garantia_titularidade_divergente IS NOT NULL
      AND garantia_vigencia_na_entrada IS NOT NULL
      AND garantia_vigencia_na_entrada IN ('VIGENTE', 'VENCIDA', 'INDETERMINAVEL'))
  );

CREATE INDEX os_origem_garantia_idx ON public.ordens_servico(os_origem_garantia_id, empresa_id, filial_id);

GRANT UPDATE (garantia_prazo_dias, garantia_decisao) ON public.ordens_servico TO korus_runtime;

CREATE FUNCTION public.korus_os_validar_retorno_garantia() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE origem public.ordens_servico%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.garantia_decisao IS NOT NULL THEN
      RAISE EXCEPTION 'retorno exige análise posterior' USING ERRCODE = '23514';
    END IF;
    IF NEW.os_origem_garantia_id IS NOT NULL THEN
      SELECT * INTO origem FROM public.ordens_servico
        WHERE id = NEW.os_origem_garantia_id AND empresa_id = NEW.empresa_id AND filial_id = NEW.filial_id;
      IF NOT FOUND OR origem.situacao <> 'ENCERRADA' OR origem.motivo_encerramento IS DISTINCT FROM 'REPARO_REALIZADO'
        OR NEW.os_raiz_garantia_id IS DISTINCT FROM COALESCE(origem.os_raiz_garantia_id, origem.id)
        OR NEW.cpf IS DISTINCT FROM origem.cpf THEN
        RAISE EXCEPTION 'origem da garantia inválida' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.garantia_prazo_dias IS DISTINCT FROM OLD.garantia_prazo_dias
     AND NOT (OLD.situacao = 'EM_EXECUCAO' AND NEW.situacao = 'PRONTA_PARA_RETIRADA') THEN
    RAISE EXCEPTION 'prazo da garantia só pode ser definido na conclusão' USING ERRCODE = '23514';
  END IF;
  IF session_user = 'korus_runtime' AND OLD.situacao = 'EM_EXECUCAO'
    AND NEW.situacao = 'PRONTA_PARA_RETIRADA' AND NEW.garantia_prazo_dias IS NULL THEN
    RAISE EXCEPTION 'conclusão exige prazo individual de garantia' USING ERRCODE = '23514';
  END IF;
  IF NEW.garantia_decisao IS DISTINCT FROM OLD.garantia_decisao AND (
    OLD.os_origem_garantia_id IS NULL OR OLD.garantia_decisao IS NOT NULL
    OR OLD.situacao <> 'EM_DIAGNOSTICO' OR NEW.situacao <> OLD.situacao
    OR current_setting('app.current_perfil', true) IS DISTINCT FROM 'ADMINISTRADOR'
    OR NEW.garantia_decisao IS NULL
    OR (NEW.garantia_decisao->>'decididaPor') IS DISTINCT FROM current_setting('app.current_usuario_id', true)
    OR NEW.garantia_decisao->>'chaveIdempotencia' IS NULL
    OR COALESCE(NEW.garantia_decisao->>'resultado', '') NOT IN ('COBERTA', 'NEGADA')
    OR COALESCE(btrim(NEW.garantia_decisao->>'justificativa'), '') = ''
    OR COALESCE(btrim(NEW.garantia_decisao->>'diagnostico'), '') = ''
    OR (NEW.garantia_decisao->>'resultado' = 'COBERTA'
      AND COALESCE(btrim(NEW.garantia_decisao->>'servicosCobertos'), '') = '')
  ) THEN
    RAISE EXCEPTION 'decisão de cobertura inválida' USING ERRCODE = '23514';
  END IF;
  IF NEW.garantia_decisao IS DISTINCT FROM OLD.garantia_decisao THEN
    INSERT INTO public.chaves_os(empresa_id, chave)
      VALUES (NEW.empresa_id, (NEW.garantia_decisao->>'chaveIdempotencia')::UUID);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER os_validar_retorno_garantia
  BEFORE INSERT OR UPDATE OF situacao, garantia_prazo_dias, garantia_decisao ON public.ordens_servico
  FOR EACH ROW EXECUTE FUNCTION public.korus_os_validar_retorno_garantia();
REVOKE ALL ON FUNCTION public.korus_os_validar_retorno_garantia() FROM PUBLIC, korus_runtime;

CREATE OR REPLACE FUNCTION public.korus_os_limitar_transicao_runtime() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE xid_atual TEXT := (txid_current() % 4294967296)::TEXT;
  perfil TEXT := current_setting('app.current_perfil', true);
  usuario UUID := NULLIF(current_setting('app.current_usuario_id', true), '')::UUID;
  autorizado BOOLEAN;
  autorizado_proposta BOOLEAN;
BEGIN
  IF current_user <> 'korus_runtime' THEN RETURN NEW; END IF;
  IF OLD.situacao = 'EM_DIAGNOSTICO' AND NEW.situacao = OLD.situacao
    AND OLD.garantia_decisao IS NULL AND NEW.garantia_decisao IS NOT NULL
    AND current_setting('app.current_perfil', true) = 'ADMINISTRADOR'
    AND (to_jsonb(NEW) - 'garantia_decisao' - 'atualizada_em') = (to_jsonb(OLD) - 'garantia_decisao' - 'atualizada_em') THEN
    RETURN NEW;
  END IF;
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
  IF (NEW.motivo_encerramento IS DISTINCT FROM OLD.motivo_encerramento
       AND NOT (NEW.situacao = 'ENCERRADA' AND OLD.motivo_encerramento IS NULL
         AND NEW.motivo_encerramento = CASE WHEN OLD.situacao = 'PRONTA_PARA_RETIRADA'
           THEN 'REPARO_REALIZADO'::public.ordem_servico_motivo_encerramento
           ELSE 'ORCAMENTO_RECUSADO'::public.ordem_servico_motivo_encerramento END))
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
    OR (OLD.situacao = 'EM_EXECUCAO' AND NEW.situacao = 'PRONTA_PARA_RETIRADA'
      AND autorizado AND NEW.conclusao_chave IS NOT NULL)
    OR (OLD.situacao IN ('PRONTA_PARA_RETIRADA', 'RECUSADA_AGUARDANDO_RETIRADA')
      AND NEW.situacao = 'ENCERRADA' AND autorizado_proposta
      AND NEW.retirada_chave IS NOT NULL
      AND EXISTS (SELECT 1 FROM public.ordens_servico_custodia_eventos c
        WHERE c.os_id = OLD.id AND c.tipo = 'ENTREGA_CLIENTE'
          AND c.xmin::TEXT = xid_atual))
  ) THEN
    RAISE EXCEPTION 'transição exige comando autorizado e auditado'
        USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
