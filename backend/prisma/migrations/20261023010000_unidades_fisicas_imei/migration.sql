BEGIN;

-- Formato e Luhn aprovados na execução da Issue #53 em 22/10/2026.
-- Não corrige conteúdo nem converte o identificador em número.
CREATE FUNCTION public.korus_imei_valido(valor TEXT) RETURNS BOOLEAN
LANGUAGE SQL IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog
AS $$
  SELECT CASE WHEN valor ~ '^[0-9]{15}$' THEN (
    SELECT sum(CASE WHEN pos % 2 = 0
      THEN (substring(valor, pos, 1)::integer * 2) / 10
         + (substring(valor, pos, 1)::integer * 2) % 10
      ELSE substring(valor, pos, 1)::integer END) % 10 = 0
    FROM generate_series(1, 15) AS pos
  ) ELSE false END
$$;
REVOKE ALL ON FUNCTION public.korus_imei_valido(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.korus_imei_valido(TEXT) TO korus_runtime;

CREATE TABLE public.unidades_fisicas (
  id UUID PRIMARY KEY,
  empresa_id UUID NOT NULL REFERENCES public.empresas(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  filial_id UUID NOT NULL,
  produto_id UUID NOT NULL,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT unidades_fisicas_id_empresa_id_filial_id_key UNIQUE (id, empresa_id, filial_id),
  CONSTRAINT unidades_fisicas_filial_fkey FOREIGN KEY (filial_id, empresa_id)
    REFERENCES public.filiais(id, empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT unidades_fisicas_produto_fkey FOREIGN KEY (produto_id, empresa_id, filial_id)
    REFERENCES public.produtos(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX unidades_fisicas_empresa_id_filial_id_produto_id_id_idx
  ON public.unidades_fisicas (empresa_id, filial_id, produto_id, id);
CREATE INDEX unidades_fisicas_produto_id_empresa_id_filial_id_idx
  ON public.unidades_fisicas (produto_id, empresa_id, filial_id);
CREATE INDEX unidades_fisicas_filial_id_empresa_id_idx
  ON public.unidades_fisicas (filial_id, empresa_id);

CREATE TABLE public.identificadores_imei (
  imei TEXT PRIMARY KEY CONSTRAINT identificadores_imei_formato_check
    CHECK (public.korus_imei_valido(imei)),
  unidade_id UUID NOT NULL,
  empresa_id UUID NOT NULL,
  filial_id UUID NOT NULL,
  created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT identificadores_imei_unidade_fkey FOREIGN KEY (unidade_id, empresa_id, filial_id)
    REFERENCES public.unidades_fisicas(id, empresa_id, filial_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX identificadores_imei_unidade_id_empresa_id_filial_id_idx
  ON public.identificadores_imei (unidade_id, empresa_id, filial_id);
CREATE INDEX identificadores_imei_empresa_id_filial_id_unidade_id_idx
  ON public.identificadores_imei (empresa_id, filial_id, unidade_id);

ALTER TABLE public.unidades_fisicas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unidades_fisicas FORCE ROW LEVEL SECURITY;
ALTER TABLE public.identificadores_imei ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.identificadores_imei FORCE ROW LEVEL SECURITY;

CREATE POLICY unidades_fisicas_migrator ON public.unidades_fisicas TO korus_migrator
  USING (true) WITH CHECK (true);
CREATE POLICY identificadores_imei_migrator ON public.identificadores_imei TO korus_migrator
  USING (true) WITH CHECK (true);

CREATE POLICY unidades_fisicas_select ON public.unidades_fisicas FOR SELECT TO korus_runtime
  USING (
    empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
    AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
    AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
    AND (SELECT public.korus_authorization_contexto_atual_valido())
  );
CREATE POLICY unidades_fisicas_insert ON public.unidades_fisicas FOR INSERT TO korus_runtime
  WITH CHECK (
    empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
    AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
    AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
    AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
    AND (SELECT public.korus_authorization_contexto_atual_valido())
  );
CREATE POLICY identificadores_imei_select ON public.identificadores_imei FOR SELECT TO korus_runtime
  USING (
    empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
    AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
    AND (SELECT current_setting('app.current_access', true)) IN ('READ_ONLY', 'READ_WRITE')
    AND (SELECT public.korus_authorization_contexto_atual_valido())
  );
CREATE POLICY identificadores_imei_insert ON public.identificadores_imei FOR INSERT TO korus_runtime
  WITH CHECK (
    empresa_id = (SELECT NULLIF(current_setting('app.current_empresa_id', true), '')::UUID)
    AND filial_id = (SELECT NULLIF(current_setting('app.current_filial_id', true), '')::UUID)
    AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
    AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
    AND (SELECT public.korus_authorization_contexto_atual_valido())
  );
REVOKE ALL ON public.unidades_fisicas, public.identificadores_imei FROM PUBLIC, korus_runtime;
GRANT SELECT, INSERT ON public.unidades_fisicas, public.identificadores_imei TO korus_runtime;

COMMIT;
