BEGIN;

-- Refuse inconsistent installations; correcting real cadastral data is manual.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.empresas e
    JOIN public.filiais f ON f.cnpj = e.cnpj
    WHERE f.empresa_id <> e.id
  ) THEN
    RAISE EXCEPTION 'Corrija as colisões de CNPJ entre empresas e filiais antes desta migration';
  END IF;
END $$;

-- Both onboarding paths must enforce cross-table uniqueness. The fixed trigger
-- checks all tenants using the existing migrator policy, without granting their
-- records to runtime. Updates remain validated by the administrative command.
CREATE FUNCTION public.korus_onboarding_validar_cnpj() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- Same transaction lock/key as the administrative create/edit commands.
  -- Queries after the lock see the previous holder's commit at READ COMMITTED.
  PERFORM pg_advisory_xact_lock(hashtextextended(left(NEW.cnpj, 8), 34));

  IF TG_TABLE_NAME = 'empresas' THEN
    IF EXISTS (
      SELECT 1 FROM public.filiais f
      WHERE f.cnpj = NEW.cnpj AND f.empresa_id <> NEW.id
    ) THEN
      RAISE EXCEPTION 'CNPJ já cadastrado' USING
        ERRCODE = '23505', CONSTRAINT = 'empresas_filiais_cnpj_key';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM public.empresas e
      WHERE e.cnpj = NEW.cnpj AND e.id <> NEW.empresa_id
    ) THEN
      RAISE EXCEPTION 'CNPJ já cadastrado' USING
        ERRCODE = '23505', CONSTRAINT = 'empresas_filiais_cnpj_key';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER empresas_onboarding_cnpj
BEFORE INSERT ON public.empresas FOR EACH ROW
EXECUTE FUNCTION public.korus_onboarding_validar_cnpj();

CREATE TRIGGER filiais_onboarding_cnpj
BEFORE INSERT ON public.filiais FOR EACH ROW
EXECUTE FUNCTION public.korus_onboarding_validar_cnpj();

REVOKE ALL ON FUNCTION public.korus_onboarding_validar_cnpj() FROM PUBLIC, korus_runtime;

COMMIT;
