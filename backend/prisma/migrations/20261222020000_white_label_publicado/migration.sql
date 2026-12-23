-- As leituras da publicação não ampliam as políticas administrativas das tabelas.
CREATE FUNCTION public.korus_white_label_leitura(
    p_empresa UUID, p_tipo TEXT, p_versao INTEGER
) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE
        WHEN p_tipo IS NULL THEN jsonb_build_object(
            'versao', t.versao_publicada, 'tema', t.publicado,
            'temLogo', l.id IS NOT NULL, 'temFavicon', f.id IS NOT NULL
        )
        WHEN p_versao = t.versao_publicada THEN
            CASE p_tipo
                WHEN 'logo' THEN (
                    SELECT jsonb_build_object('id', l.id, 'tipo', l.tipo, 'mime', l.mime,
                        'tamanho', l.tamanho, 'chaveObjeto', l.chave_objeto, 'etag', l.etag)
                    WHERE l.id IS NOT NULL
                )
                WHEN 'favicon' THEN (
                    SELECT jsonb_build_object('id', f.id, 'tipo', f.tipo, 'mime', f.mime,
                        'tamanho', f.tamanho, 'chaveObjeto', f.chave_objeto, 'etag', f.etag)
                    WHERE f.id IS NOT NULL
                )
            END
    END
    FROM public.white_label_temas t
    LEFT JOIN public.white_label_midias l
        ON l.empresa_id = t.empresa_id AND l.id = t.logo_publicado_id
        AND l.tipo = 'logo' AND l.etag IS NOT NULL AND NOT l.removendo
    LEFT JOIN public.white_label_midias f
        ON f.empresa_id = t.empresa_id AND f.id = t.favicon_publicado_id
        AND f.tipo = 'favicon' AND f.etag IS NOT NULL AND NOT f.removendo
    WHERE t.empresa_id = p_empresa AND t.publicado IS NOT NULL
$$;

CREATE FUNCTION public.korus_white_label_publicado(p_tipo TEXT, p_versao INTEGER) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    empresa UUID := NULLIF(current_setting('app.current_empresa_id', true), '')::UUID;
    ator UUID := NULLIF(current_setting('app.current_usuario_id', true), '')::UUID;
    perfil TEXT := current_setting('app.current_perfil', true);
    filial UUID := NULLIF(current_setting('app.current_filial_id', true), '')::UUID;
    acesso TEXT := current_setting('app.current_access', true);
BEGIN
    IF empresa IS NULL OR ator IS NULL OR perfil IS NULL
        OR perfil NOT IN ('ADMINISTRADOR', 'OPERACIONAL')
        OR NOT COALESCE(public.korus_authorization_contexto_valido(
            ator, perfil::public.usuario_perfil, empresa, filial, acesso
        ), false)
    THEN RETURN NULL; END IF;
    RETURN public.korus_white_label_leitura(empresa, p_tipo, p_versao);
END
$$;

CREATE FUNCTION public.korus_white_label_proposta(
    p_hash CHAR(64), p_tipo TEXT, p_versao INTEGER
) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE publicacao JSONB;
BEGIN
    IF (p_tipo IS NOT NULL AND p_tipo <> 'logo') OR public.korus_os_consultar_link(p_hash) IS NULL
    THEN RETURN NULL; END IF;
    -- A consulta do link só estabelece este contexto depois de validar a proposta.
    publicacao := public.korus_white_label_leitura(
        NULLIF(current_setting('app.current_empresa_id', true), '')::UUID, p_tipo, p_versao
    );
    IF p_tipo IS NULL THEN RETURN publicacao - 'temFavicon'; END IF;
    RETURN publicacao;
END
$$;

REVOKE ALL ON FUNCTION public.korus_white_label_leitura(UUID, TEXT, INTEGER),
    public.korus_white_label_publicado(TEXT, INTEGER),
    public.korus_white_label_proposta(CHAR, TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_white_label_publicado(TEXT, INTEGER),
    public.korus_white_label_proposta(CHAR, TEXT, INTEGER) TO korus_runtime;
