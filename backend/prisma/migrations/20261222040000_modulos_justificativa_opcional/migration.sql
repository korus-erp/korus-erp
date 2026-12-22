BEGIN;

-- A confirmação administrativa atual pode omitir o texto. A assinatura,
-- os grants e a entrada pública que trava a empresa são preservados.
CREATE OR REPLACE FUNCTION public.korus_admin_alterar_modulos_empresa_travada(p_empresa UUID, p_versao BIGINT,
  p_alteracoes JSONB, p_justificativa TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  versao_atual BIGINT;
  antes JSONB;
  desejado JSONB;
  alterados_antes JSONB;
  alterados_depois JSONB;
  motivo TEXT;
BEGIN
  IF public.korus_admin_autorizado() IS NOT TRUE THEN
    RAISE EXCEPTION 'Acesso administrativo necessário' USING ERRCODE = 'K0403';
  END IF;
  IF p_versao IS NULL OR p_versao < 1
    OR (p_justificativa IS NOT NULL AND (
      char_length(p_justificativa) NOT BETWEEN 1 AND 500
      OR p_justificativa <> btrim(p_justificativa) OR p_justificativa ~ '[[:cntrl:]]'
    ))
    OR jsonb_typeof(p_alteracoes) IS DISTINCT FROM 'object'
    OR p_alteracoes = '{}'::JSONB
  THEN RAISE EXCEPTION 'Alteração de módulos inválida' USING ERRCODE = 'K0400'; END IF;
  IF EXISTS (
      SELECT 1 FROM jsonb_each(p_alteracoes) a
      LEFT JOIN public.modulos_catalogo m ON m.codigo = a.key
      WHERE m.codigo IS NULL OR jsonb_typeof(a.value) <> 'boolean'
    )
  THEN RAISE EXCEPTION 'Alteração de módulos inválida' USING ERRCODE = 'K0400'; END IF;

  SELECT versao INTO versao_atual FROM public.empresas_configuracoes_modulares
    WHERE empresa_id = p_empresa FOR UPDATE;
  IF NOT FOUND THEN
    IF NOT EXISTS (SELECT 1 FROM public.empresas WHERE id = p_empresa) THEN
      RAISE EXCEPTION 'Empresa não encontrada' USING ERRCODE = 'K0404';
    END IF;
    RAISE EXCEPTION 'Configuração de módulos ausente';
  END IF;
  IF versao_atual <> p_versao THEN
    RAISE EXCEPTION 'Versão defasada' USING ERRCODE = 'K0409';
  END IF;
  SELECT jsonb_object_agg(codigo, habilitado) INTO antes
    FROM public.empresas_modulos WHERE empresa_id = p_empresa;
  IF NOT public.korus_modulos_grafo_valido() OR public.korus_estado_modular_valido(antes) IS NOT TRUE THEN
    RAISE EXCEPTION 'Configuração de módulos inválida';
  END IF;

  desejado := antes || p_alteracoes;
  IF public.korus_estado_modular_valido(desejado) IS NOT TRUE THEN
    RAISE EXCEPTION 'Disponibilidade ou dependências incompatíveis' USING ERRCODE = 'K0409';
  END IF;
  IF antes = desejado THEN RETURN public.korus_admin_consultar_modulos(p_empresa); END IF;

  SELECT jsonb_object_agg(a.key, antes->a.key), jsonb_object_agg(a.key, a.value)
    INTO alterados_antes, alterados_depois
    FROM jsonb_each(p_alteracoes) a WHERE antes->a.key IS DISTINCT FROM a.value;
  UPDATE public.empresas_modulos m SET habilitado = d.value::BOOLEAN
    FROM jsonb_each(alterados_depois) d WHERE m.empresa_id = p_empresa AND m.codigo = d.key;
  UPDATE public.empresas_configuracoes_modulares
    SET versao = versao_atual + 1, atualizada_em = clock_timestamp()
    WHERE empresa_id = p_empresa;

  motivo := public.korus_auditoria_texto(regexp_replace(p_justificativa,
    '\m([[:alnum:]]{2}\.[[:alnum:]]{3}\.[[:alnum:]]{3}/[[:alnum:]]{4}-[0-9]{2}|[0-9]{14}|[A-Z0-9]{12}[0-9]{2})\M',
    '[CNPJ OMITIDO]', 'gi'));
  -- Audit inside the only granted mutation. A caller cannot persist the
  -- configuration separately from the audit or supply the actor.
  INSERT INTO public.eventos_auditoria(id, ator_tipo, ator_usuario_id, acao, entidade,
    entidade_id, resultado, escopo, empresa_id, filial_id, antes, depois)
  VALUES (gen_random_uuid(), 'USUARIO', NULLIF(current_setting('app.current_usuario_id', true), '')::UUID,
    'ALTERAR_MODULOS_EMPRESA', 'EMPRESA', p_empresa, 'SUCESSO', 'ADMINISTRATIVO', p_empresa, NULL,
    jsonb_build_object('versao', versao_atual::TEXT, 'modulos', alterados_antes),
    jsonb_build_object('versao', (versao_atual + 1)::TEXT, 'modulos', alterados_depois)
      || CASE WHEN motivo IS NOT NULL THEN jsonb_build_object('justificativa', motivo) ELSE '{}'::JSONB END);

  RETURN public.korus_admin_consultar_modulos(p_empresa);
END $$;

REVOKE ALL ON FUNCTION public.korus_admin_alterar_modulos_empresa_travada(UUID, BIGINT, JSONB, TEXT)
  FROM PUBLIC, korus_runtime;

COMMIT;
