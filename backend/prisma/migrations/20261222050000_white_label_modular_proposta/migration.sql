BEGIN;

-- As duas consultas chamam este teste somente depois do link autorizado de OS,
-- que já validou e travou a configuração modular da empresa vinculada.
CREATE FUNCTION public.korus_white_label_capacidade_proposta() RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.empresas_modulos m
        WHERE m.empresa_id = NULLIF(current_setting('app.current_empresa_id', true), '')::UUID
          AND m.codigo = 'WHITE_LABEL' AND m.habilitado
    )
$$;
REVOKE ALL ON FUNCTION public.korus_white_label_capacidade_proposta() FROM PUBLIC, korus_runtime;

CREATE OR REPLACE FUNCTION public.korus_white_label_proposta(
    p_hash CHAR(64), p_tipo TEXT, p_versao INTEGER
) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE publicacao JSONB;
BEGIN
    IF (p_tipo IS NOT NULL AND p_tipo <> 'logo') OR public.korus_os_consultar_link(p_hash) IS NULL
    THEN RETURN NULL; END IF;
    IF public.korus_white_label_capacidade_proposta() IS NOT TRUE THEN RETURN NULL; END IF;

    publicacao := public.korus_white_label_leitura(
        NULLIF(current_setting('app.current_empresa_id', true), '')::UUID, p_tipo, p_versao
    );
    IF p_tipo IS NULL THEN RETURN publicacao - 'temFavicon'; END IF;
    RETURN publicacao;
END
$$;

CREATE OR REPLACE FUNCTION public.korus_os_consultar_link_com_marca(p_hash CHAR(64)) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    proposta JSONB := public.korus_os_consultar_link(p_hash);
    tema JSONB;
BEGIN
    IF proposta IS NULL THEN RETURN NULL; END IF;

    BEGIN
        IF public.korus_white_label_capacidade_proposta() IS TRUE THEN
            tema := public.korus_white_label_leitura(
                NULLIF(current_setting('app.current_empresa_id', true), '')::UUID, NULL, NULL
            ) - 'temFavicon';
        END IF;
    EXCEPTION WHEN OTHERS THEN
        -- A leitura opcional da marca não deve impedir a consulta da proposta.
        tema := NULL;
    END;

    RETURN proposta || jsonb_build_object('temaPublicado', tema);
END
$$;

COMMIT;
