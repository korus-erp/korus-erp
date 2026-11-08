BEGIN;

-- This projection grants no direct SELECT on the append-only audit table.
-- Only the administrator of the company and the consulted active branch can
-- read successful account-block events for an operational currently in it.
CREATE FUNCTION public.korus_operacional_historico_bloqueios(p_usuario UUID, p_pagina INTEGER, p_limite INTEGER)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_empresa UUID := NULLIF(current_setting('app.current_empresa_id', true), '')::UUID;
  v_filial UUID := NULLIF(current_setting('app.current_filial_id', true), '')::UUID;
  v_ator UUID := NULLIF(current_setting('app.current_usuario_id', true), '')::UUID;
  v_total BIGINT; v_itens JSONB;
BEGIN
  IF current_setting('app.current_perfil', true) IS DISTINCT FROM 'ADMINISTRADOR'
    OR current_setting('app.current_access', true) IS DISTINCT FROM 'READ_WRITE'
    OR public.korus_authorization_contexto_valido(v_ator, 'ADMINISTRADOR', v_empresa, v_filial, 'READ_WRITE') IS NOT TRUE
  THEN RAISE EXCEPTION 'Não autorizado' USING ERRCODE = 'K0403'; END IF;
  IF p_pagina IS NULL OR p_pagina NOT BETWEEN 1 AND 100000 OR p_limite IS NULL OR p_limite NOT BETWEEN 1 AND 100
  THEN RAISE EXCEPTION 'Paginação inválida' USING ERRCODE = 'K0400'; END IF;
  PERFORM 1 FROM public.usuarios WHERE id = p_usuario AND empresa_id = v_empresa AND filial_id = v_filial AND perfil = 'OPERACIONAL';
  IF NOT FOUND THEN RAISE EXCEPTION 'Usuário não encontrado' USING ERRCODE = 'K0404'; END IF;

  SELECT count(*) INTO v_total FROM public.eventos_auditoria e
    WHERE e.empresa_id = v_empresa AND e.filial_id = v_filial AND e.entidade_id = p_usuario
      AND e.entidade = 'USUARIO' AND e.escopo = 'OPERACIONAL' AND e.resultado = 'SUCESSO'
      AND e.acao IN ('BLOQUEAR_CONTA', 'DESBLOQUEAR_CONTA');
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', q.id, 'acao', q.acao, 'motivo', q.motivo,
    'responsavel', q.responsavel, 'ocorridoEm', q.ocorrido_em) ORDER BY q.ocorrido_em DESC, q.id DESC), '[]'::JSONB)
  INTO v_itens FROM (
    SELECT e.id, e.acao, e.depois->>'justificativa' AS motivo, COALESCE(a.nome, 'Usuário indisponível') AS responsavel, e.ocorrido_em
    FROM public.eventos_auditoria e LEFT JOIN public.usuarios a ON a.id = e.ator_usuario_id
    WHERE e.empresa_id = v_empresa AND e.filial_id = v_filial AND e.entidade_id = p_usuario
      AND e.entidade = 'USUARIO' AND e.escopo = 'OPERACIONAL' AND e.resultado = 'SUCESSO'
      AND e.acao IN ('BLOQUEAR_CONTA', 'DESBLOQUEAR_CONTA')
    ORDER BY e.ocorrido_em DESC, e.id DESC LIMIT p_limite OFFSET (p_pagina - 1)::BIGINT * p_limite
  ) q;
  RETURN jsonb_build_object('empresaId', v_empresa, 'filialId', v_filial, 'usuarioId', p_usuario,
    'itens', v_itens, 'total', v_total, 'pagina', p_pagina, 'limite', p_limite);
END $$;

REVOKE ALL ON FUNCTION public.korus_operacional_historico_bloqueios(UUID, INTEGER, INTEGER) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_operacional_historico_bloqueios(UUID, INTEGER, INTEGER) TO korus_runtime;

CREATE INDEX eventos_auditoria_bloqueios_usuario_idx ON public.eventos_auditoria
  (empresa_id, filial_id, entidade_id, ocorrido_em DESC, id DESC)
  WHERE entidade = 'USUARIO' AND escopo = 'OPERACIONAL' AND resultado = 'SUCESSO'
    AND acao IN ('BLOQUEAR_CONTA', 'DESBLOQUEAR_CONTA');

COMMIT;
