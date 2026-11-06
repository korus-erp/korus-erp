BEGIN;

-- Reservas imutáveis de teste também limitam tentativas entre instâncias/reinícios.
CREATE INDEX eventos_auditoria_teste_smtp_horario_idx
  ON public.eventos_auditoria(ocorrido_em, ator_usuario_id)
  WHERE acao = 'SOLICITAR_TESTE_SMTP';
CREATE UNIQUE INDEX eventos_auditoria_teste_smtp_conclusao_idx
  ON public.eventos_auditoria(entidade_id) WHERE acao = 'CONCLUIR_TESTE_SMTP';

CREATE FUNCTION public.korus_admin_reservar_teste_smtp(p_versao INTEGER) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_agora TIMESTAMPTZ; v_id UUID; v_config public.configuracao_smtp%ROWTYPE;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403';
  END IF;
  IF p_versao IS NULL OR p_versao < 1 THEN
    RAISE EXCEPTION 'Configuração salva obrigatória' USING ERRCODE = 'K0409';
  END IF;
  PERFORM pg_advisory_xact_lock(61, 2);
  v_agora := clock_timestamp();
  SELECT * INTO v_config FROM public.configuracao_smtp FOR SHARE;
  IF NOT FOUND OR v_config.versao <> p_versao THEN
    RAISE EXCEPTION 'Configuração alterada ou ausente' USING ERRCODE = 'K0409';
  END IF;
  IF EXISTS (SELECT 1 FROM public.eventos_auditoria
      WHERE acao = 'SOLICITAR_TESTE_SMTP'
        AND ator_usuario_id = current_setting('app.current_usuario_id')::UUID
        AND ocorrido_em > v_agora - INTERVAL '1 minute')
    OR (SELECT count(*) FROM public.eventos_auditoria
      WHERE acao = 'SOLICITAR_TESTE_SMTP' AND ocorrido_em > v_agora - INTERVAL '1 hour') >= 10
  THEN
    RAISE EXCEPTION 'Limite de testes atingido' USING ERRCODE = 'K0429';
  END IF;
  v_id := gen_random_uuid();
  INSERT INTO public.eventos_auditoria(id, ocorrido_em, ator_tipo, ator_usuario_id,
    acao, entidade, entidade_id, resultado, escopo, depois)
  VALUES (v_id, v_agora, 'USUARIO', current_setting('app.current_usuario_id')::UUID,
    'SOLICITAR_TESTE_SMTP', 'TESTE_SMTP', v_id, 'SOLICITADO', 'ADMINISTRATIVO',
    jsonb_build_object('versao', v_config.versao));
  RETURN jsonb_build_object('tentativaId', v_id, 'versao', v_config.versao, 'dadosCifrados', v_config.dados_cifrados);
END $$;

CREATE FUNCTION public.korus_admin_concluir_teste_smtp(p_tentativa UUID, p_aceito BOOLEAN) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_versao JSONB;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403';
  END IF;
  IF p_tentativa IS NULL OR p_aceito IS NULL THEN
    RAISE EXCEPTION 'Resultado inválido' USING ERRCODE = 'K0400';
  END IF;
  PERFORM pg_advisory_xact_lock(61, 2);
  SELECT depois INTO v_versao FROM public.eventos_auditoria
    WHERE id = p_tentativa AND acao = 'SOLICITAR_TESTE_SMTP'
      AND ator_usuario_id = current_setting('app.current_usuario_id')::UUID;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tentativa não autorizada' USING ERRCODE = 'K0403';
  END IF;
  IF EXISTS (SELECT 1 FROM public.eventos_auditoria
    WHERE entidade = 'TESTE_SMTP' AND entidade_id = p_tentativa AND acao = 'CONCLUIR_TESTE_SMTP') THEN
    RETURN;
  END IF;
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id,
    acao, entidade, entidade_id, resultado, escopo, depois)
  VALUES (gen_random_uuid(), 'USUARIO', current_setting('app.current_usuario_id')::UUID,
    'CONCLUIR_TESTE_SMTP', 'TESTE_SMTP', p_tentativa,
    CASE WHEN p_aceito THEN 'SUCESSO' ELSE 'FALHA' END, 'ADMINISTRATIVO', v_versao);
END $$;

REVOKE ALL ON FUNCTION public.korus_admin_reservar_teste_smtp(INTEGER),
  public.korus_admin_concluir_teste_smtp(UUID, BOOLEAN) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_admin_reservar_teste_smtp(INTEGER),
  public.korus_admin_concluir_teste_smtp(UUID, BOOLEAN) TO korus_runtime;

COMMIT;
