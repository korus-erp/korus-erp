BEGIN;

-- O token restringe a busca à empresa e à filial do próprio link.
-- A configuração fica travada até o fim da consulta/decisão pública.
CREATE FUNCTION public.korus_os_capacidade_link(p_hash CHAR(64)) RETURNS BOOLEAN
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_empresa UUID;
  v_filial UUID;
  v_estado JSONB;
BEGIN
  SELECT l.empresa_id, l.filial_id INTO v_empresa, v_filial
    FROM public.ordens_servico_links_decisao l WHERE l.token_hash = p_hash;
  IF NOT FOUND THEN RETURN false; END IF;

  PERFORM 1 FROM public.empresas e WHERE e.id = v_empresa AND e.status = 'ATIVA' FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;

  PERFORM 1 FROM public.filiais f
    WHERE f.empresa_id = v_empresa AND f.id = v_filial AND f.ativa FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;

  PERFORM 1 FROM public.empresas_configuracoes_modulares c
    WHERE c.empresa_id = v_empresa FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;

  SELECT jsonb_object_agg(m.codigo, m.habilitado) INTO v_estado
    FROM public.empresas_modulos m WHERE m.empresa_id = v_empresa;
  RETURN public.korus_modulos_grafo_valido() IS TRUE
    AND public.korus_estado_modular_valido(v_estado) IS TRUE
    AND (v_estado->'ORDENS_SERVICO' = 'true'::JSONB) IS TRUE;
END;
$$;
REVOKE ALL ON FUNCTION public.korus_os_capacidade_link(CHAR) FROM PUBLIC, korus_runtime;

ALTER FUNCTION public.korus_os_consultar_link(CHAR) RENAME TO korus_os_consultar_link_autorizado;
ALTER FUNCTION public.korus_os_decidir_link(CHAR, INTEGER, TEXT, UUID) RENAME TO korus_os_decidir_link_autorizado;
REVOKE ALL ON FUNCTION public.korus_os_consultar_link_autorizado(CHAR),
  public.korus_os_decidir_link_autorizado(CHAR, INTEGER, TEXT, UUID) FROM PUBLIC, korus_runtime;

CREATE FUNCTION public.korus_os_consultar_link(p_hash CHAR(64)) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF public.korus_os_capacidade_link(p_hash) IS NOT TRUE THEN RETURN NULL; END IF;
  RETURN public.korus_os_consultar_link_autorizado(p_hash);
END;
$$;

CREATE FUNCTION public.korus_os_decidir_link(p_hash CHAR(64), p_versao INTEGER,
  p_tipo TEXT, p_chave UUID) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF public.korus_os_capacidade_link(p_hash) IS NOT TRUE THEN
    RETURN '{"erro":"INVALID"}'::JSONB;
  END IF;
  RETURN public.korus_os_decidir_link_autorizado(p_hash, p_versao, p_tipo, p_chave);
END;
$$;

REVOKE ALL ON FUNCTION public.korus_os_consultar_link(CHAR),
  public.korus_os_decidir_link(CHAR, INTEGER, TEXT, UUID) FROM PUBLIC, korus_runtime;
GRANT EXECUTE ON FUNCTION public.korus_os_consultar_link(CHAR),
  public.korus_os_decidir_link(CHAR, INTEGER, TEXT, UUID) TO korus_runtime;

COMMIT;
