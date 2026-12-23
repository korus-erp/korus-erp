-- Uma referência publicada inválida usa o mesmo fallback de um tema ausente.
CREATE OR REPLACE FUNCTION public.korus_white_label_leitura(
    p_empresa UUID, p_tipo TEXT, p_versao INTEGER
) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE
        WHEN p_tipo IS NULL
            AND (t.logo_publicado_id IS NULL OR l.id IS NOT NULL)
            AND (t.favicon_publicado_id IS NULL OR f.id IS NOT NULL) THEN jsonb_build_object(
            'versao', t.versao_publicada, 'tema', t.publicado,
            'temLogo', l.id IS NOT NULL, 'temFavicon', f.id IS NOT NULL
        )
        WHEN p_versao = t.versao_publicada THEN
            CASE p_tipo WHEN 'logo' THEN m.logo WHEN 'favicon' THEN m.favicon END
    END
    FROM public.white_label_temas t
    LEFT JOIN public.white_label_midias l
        ON l.empresa_id = t.empresa_id AND l.id = t.logo_publicado_id
        AND l.tipo = 'logo' AND l.etag IS NOT NULL AND NOT l.removendo
    LEFT JOIN public.white_label_midias f
        ON f.empresa_id = t.empresa_id AND f.id = t.favicon_publicado_id
        AND f.tipo = 'favicon' AND f.etag IS NOT NULL AND NOT f.removendo
    CROSS JOIN LATERAL (
        SELECT
            CASE WHEN l.id IS NOT NULL THEN jsonb_build_object('id', l.id, 'tipo', l.tipo, 'mime', l.mime,
                'tamanho', l.tamanho, 'chaveObjeto', l.chave_objeto, 'etag', l.etag) END AS logo,
            CASE WHEN f.id IS NOT NULL THEN jsonb_build_object('id', f.id, 'tipo', f.tipo, 'mime', f.mime,
                'tamanho', f.tamanho, 'chaveObjeto', f.chave_objeto, 'etag', f.etag) END AS favicon
    ) m
    WHERE t.empresa_id = p_empresa AND t.publicado IS NOT NULL
$$;

CREATE FUNCTION public.korus_os_consultar_link_com_marca(p_hash CHAR(64)) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    proposta JSONB := public.korus_os_consultar_link(p_hash);
    tema JSONB;
BEGIN
    IF proposta IS NULL THEN RETURN NULL; END IF;

    BEGIN
        tema := public.korus_white_label_leitura(
            NULLIF(current_setting('app.current_empresa_id', true), '')::UUID, NULL, NULL
        ) - 'temFavicon';
    EXCEPTION WHEN OTHERS THEN
        -- A leitura opcional da marca não deve impedir a consulta da proposta.
        tema := NULL;
    END;

    RETURN proposta || jsonb_build_object('temaPublicado', tema);
END
$$;

REVOKE ALL ON FUNCTION public.korus_os_consultar_link_com_marca(CHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_os_consultar_link_com_marca(CHAR) TO korus_runtime;
