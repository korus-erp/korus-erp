CREATE TABLE public.white_label_midias (
    empresa_id UUID NOT NULL REFERENCES public.empresas(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    id UUID NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('logo', 'favicon')),
    mime TEXT NOT NULL CHECK (mime IN ('image/png', 'image/webp')),
    tamanho INTEGER NOT NULL CHECK (tamanho > 0 AND tamanho <= 2097152),
    chave_objeto TEXT NOT NULL,
    etag TEXT,
    removendo BOOLEAN NOT NULL DEFAULT FALSE,
    revisar_em TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    limpeza_token UUID,
    criada_em TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (empresa_id, id),
    CHECK (tipo <> 'favicon' OR (mime = 'image/png' AND tamanho <= 262144))
);

CREATE UNIQUE INDEX white_label_midias_chave_objeto_key ON public.white_label_midias(chave_objeto);
CREATE INDEX white_label_midias_revisar_em_idx ON public.white_label_midias(revisar_em);

CREATE TABLE public.white_label_temas (
    empresa_id UUID PRIMARY KEY REFERENCES public.empresas(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    revisao INTEGER NOT NULL DEFAULT 0 CHECK (revisao >= 0),
    rascunho JSONB NOT NULL CHECK (jsonb_typeof(rascunho) = 'object'),
    versao_publicada INTEGER CHECK (versao_publicada BETWEEN 1 AND revisao),
    publicado JSONB CHECK (publicado IS NULL OR jsonb_typeof(publicado) = 'object'),
    logo_rascunho_id UUID,
    favicon_rascunho_id UUID,
    logo_publicado_id UUID,
    favicon_publicado_id UUID,
    CHECK ((publicado IS NULL) = (versao_publicada IS NULL)),
    CHECK (publicado IS NOT NULL OR (logo_publicado_id IS NULL AND favicon_publicado_id IS NULL)),
    FOREIGN KEY (empresa_id, logo_rascunho_id)
        REFERENCES public.white_label_midias(empresa_id, id) ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (empresa_id, favicon_rascunho_id)
        REFERENCES public.white_label_midias(empresa_id, id) ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (empresa_id, logo_publicado_id)
        REFERENCES public.white_label_midias(empresa_id, id) ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (empresa_id, favicon_publicado_id)
        REFERENCES public.white_label_midias(empresa_id, id) ON UPDATE CASCADE ON DELETE RESTRICT
);

ALTER TABLE public.white_label_temas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.white_label_temas FORCE ROW LEVEL SECURITY;
ALTER TABLE public.white_label_midias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.white_label_midias FORCE ROW LEVEL SECURITY;

CREATE POLICY white_label_temas_admin ON public.white_label_temas TO korus_runtime
USING (
    (SELECT public.korus_admin_autorizado())
    AND empresa_id = (SELECT NULLIF(current_setting('app.white_label_empresa_id', true), '')::UUID)
)
WITH CHECK (
    (SELECT public.korus_admin_autorizado())
    AND empresa_id = (SELECT NULLIF(current_setting('app.white_label_empresa_id', true), '')::UUID)
);

CREATE POLICY white_label_midias_admin ON public.white_label_midias TO korus_runtime
USING (
    (SELECT public.korus_admin_autorizado())
    AND empresa_id = (SELECT NULLIF(current_setting('app.white_label_empresa_id', true), '')::UUID)
)
WITH CHECK (
    (SELECT public.korus_admin_autorizado())
    AND empresa_id = (SELECT NULLIF(current_setting('app.white_label_empresa_id', true), '')::UUID)
);

GRANT SELECT, INSERT, UPDATE ON public.white_label_temas TO korus_runtime;
GRANT SELECT, INSERT ON public.white_label_midias TO korus_runtime;
GRANT UPDATE (etag) ON public.white_label_midias TO korus_runtime;

CREATE POLICY eventos_auditoria_white_label_admin_insert ON public.eventos_auditoria
FOR INSERT TO korus_runtime WITH CHECK (
    (SELECT public.korus_admin_autorizado())
    AND ator_tipo = 'USUARIO'
    AND ator_usuario_id = NULLIF(current_setting('app.current_usuario_id', true), '')::UUID
    AND escopo = 'ADMINISTRATIVO' AND entidade = 'EMPRESA' AND entidade_id = empresa_id
    AND empresa_id = NULLIF(current_setting('app.white_label_empresa_id', true), '')::UUID
    AND filial_id IS NULL AND resultado = 'SUCESSO'
    AND acao IN ('WHITE_LABEL_EDITAR', 'WHITE_LABEL_ATUALIZAR_MIDIA', 'WHITE_LABEL_PUBLICAR')
);

CREATE POLICY white_label_temas_migrator ON public.white_label_temas TO korus_migrator USING (true);
CREATE POLICY white_label_midias_migrator ON public.white_label_midias TO korus_migrator USING (true);

CREATE FUNCTION public.korus_white_label_ativas(p_empresa UUID, p_midia UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.white_label_temas t
        WHERE t.empresa_id = p_empresa
          AND p_midia IN (t.logo_rascunho_id, t.favicon_rascunho_id, t.logo_publicado_id, t.favicon_publicado_id)
    )
$$;

CREATE FUNCTION public.korus_white_label_reservar_limpeza()
RETURNS TABLE (empresa UUID, midia UUID, chave TEXT, token UUID)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE alvo UUID;
BEGIN
    -- O editor usa a mesma trava da empresa antes de anexar um objeto validado.
    SELECT e.id INTO alvo FROM public.empresas e
    WHERE EXISTS (
        SELECT 1 FROM public.white_label_midias m
        WHERE m.empresa_id = e.id AND m.revisar_em <= clock_timestamp()
          AND (m.etag IS NOT NULL OR m.criada_em < clock_timestamp() - interval '10 minutes')
          AND NOT public.korus_white_label_ativas(m.empresa_id, m.id)
    )
    ORDER BY e.id
    LIMIT 1 FOR UPDATE OF e SKIP LOCKED;
    IF alvo IS NULL THEN RETURN; END IF;

    RETURN QUERY
    WITH lote AS (
        SELECT m.id FROM public.white_label_midias m
        WHERE m.empresa_id = alvo AND m.revisar_em <= clock_timestamp()
          AND (m.etag IS NOT NULL OR m.criada_em < clock_timestamp() - interval '10 minutes')
          AND NOT public.korus_white_label_ativas(m.empresa_id, m.id)
        ORDER BY m.revisar_em, m.id LIMIT 3
    )
    UPDATE public.white_label_midias m
    SET removendo = true, limpeza_token = gen_random_uuid(), revisar_em = clock_timestamp() + interval '5 minutes'
    FROM lote WHERE m.empresa_id = alvo AND m.id = lote.id
    RETURNING m.empresa_id, m.id, m.chave_objeto, m.limpeza_token;
END
$$;

CREATE FUNCTION public.korus_white_label_concluir_limpeza(p_empresa UUID, p_midia UUID, p_token UUID)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM public.white_label_midias m
    WHERE m.empresa_id = p_empresa AND m.id = p_midia AND m.limpeza_token = p_token
      AND m.removendo AND NOT public.korus_white_label_ativas(m.empresa_id, m.id)
$$;

REVOKE ALL ON FUNCTION public.korus_white_label_ativas(UUID, UUID),
    public.korus_white_label_reservar_limpeza(),
    public.korus_white_label_concluir_limpeza(UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_white_label_reservar_limpeza(),
    public.korus_white_label_concluir_limpeza(UUID, UUID, UUID) TO korus_runtime;
