BEGIN;
CREATE TABLE public.importacoes_produtos (
  empresa_id uuid NOT NULL,
  filial_id uuid NOT NULL,
  hash text NOT NULL CHECK (hash ~ '^[a-f0-9]{64}$'),
  criado_em timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (empresa_id, filial_id, hash),
  FOREIGN KEY (filial_id, empresa_id) REFERENCES public.filiais(id, empresa_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
ALTER TABLE public.importacoes_produtos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.importacoes_produtos FORCE ROW LEVEL SECURITY;
CREATE POLICY migrator ON public.importacoes_produtos TO korus_migrator USING (true) WITH CHECK (true);
CREATE POLICY leitura ON public.importacoes_produtos FOR SELECT TO korus_runtime USING (
  empresa_id = (SELECT nullif(current_setting('app.current_empresa_id', true), '')::uuid)
  AND filial_id = (SELECT nullif(current_setting('app.current_filial_id', true), '')::uuid)
  AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
  AND (SELECT public.korus_authorization_contexto_atual_valido()));
CREATE POLICY insercao ON public.importacoes_produtos FOR INSERT TO korus_runtime WITH CHECK (
  empresa_id = (SELECT nullif(current_setting('app.current_empresa_id', true), '')::uuid)
  AND filial_id = (SELECT nullif(current_setting('app.current_filial_id', true), '')::uuid)
  AND (SELECT current_setting('app.current_access', true)) = 'READ_WRITE'
  AND (SELECT current_setting('app.current_perfil', true)) IN ('ADMINISTRADOR', 'OPERACIONAL')
  AND (SELECT public.korus_authorization_contexto_atual_valido()));
REVOKE ALL ON public.importacoes_produtos FROM PUBLIC, korus_runtime;
GRANT SELECT, INSERT ON public.importacoes_produtos TO korus_runtime;
COMMIT;
