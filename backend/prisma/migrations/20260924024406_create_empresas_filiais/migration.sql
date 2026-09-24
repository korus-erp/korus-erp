-- CreateEnum
CREATE TYPE "empresa_status" AS ENUM ('ATIVA', 'BLOQUEADA');

-- CreateTable
CREATE TABLE "empresas" (
    "id" UUID NOT NULL,
    "status" "empresa_status" NOT NULL DEFAULT 'ATIVA',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "empresas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "filiais" (
    "id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "nome" TEXT NOT NULL,
    "cnpj" CHAR(14) NOT NULL,
    "endereco" TEXT NOT NULL,
    "contato" TEXT NOT NULL,
    "ativa" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "filiais_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "filiais_cnpj_key" ON "filiais"("cnpj");

-- CreateIndex
CREATE INDEX "filiais_empresa_id_ativa_idx" ON "filiais"("empresa_id", "ativa");

-- CreateIndex
CREATE UNIQUE INDEX "filiais_id_empresa_id_key" ON "filiais"("id", "empresa_id");

-- AddForeignKey
ALTER TABLE "filiais" ADD CONSTRAINT "filiais_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- PostgreSQL customizations not represented by Prisma Schema.
ALTER TABLE "filiais"
ADD CONSTRAINT "filiais_cnpj_formato_check"
CHECK ("cnpj" ~ '^[A-Z0-9]{12}[0-9]{2}$');

CREATE FUNCTION "garantir_filial_ativa_da_empresa"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    "empresa_afetada_id" UUID;
    "empresa_anterior_id" UUID;
BEGIN
    IF TG_TABLE_NAME = 'empresas' THEN
        "empresa_afetada_id" := NEW."id";
    ELSIF TG_OP = 'DELETE' THEN
        "empresa_afetada_id" := OLD."empresa_id";
    ELSE
        "empresa_afetada_id" := NEW."empresa_id";
        IF TG_OP = 'UPDATE' THEN
            "empresa_anterior_id" := OLD."empresa_id";
        END IF;
    END IF;

    PERFORM 1
    FROM "empresas"
    WHERE "id" = "empresa_afetada_id" OR "id" = "empresa_anterior_id"
    ORDER BY "id"
    FOR UPDATE;

    IF EXISTS (
        SELECT 1 FROM "empresas" WHERE "id" = "empresa_afetada_id"
    ) AND NOT EXISTS (
        SELECT 1
        FROM "filiais"
        WHERE "empresa_id" = "empresa_afetada_id" AND "ativa" = true
    ) THEN
        RAISE EXCEPTION 'empresa deve possuir ao menos uma filial ativa'
            USING ERRCODE = '23514';
    END IF;

    IF "empresa_anterior_id" IS DISTINCT FROM "empresa_afetada_id"
        AND EXISTS (
            SELECT 1 FROM "empresas" WHERE "id" = "empresa_anterior_id"
        )
        AND NOT EXISTS (
            SELECT 1
            FROM "filiais"
            WHERE "empresa_id" = "empresa_anterior_id" AND "ativa" = true
        )
    THEN
        RAISE EXCEPTION 'empresa deve possuir ao menos uma filial ativa'
            USING ERRCODE = '23514';
    END IF;

    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION "garantir_filial_ativa_da_empresa"() FROM PUBLIC;

CREATE CONSTRAINT TRIGGER "empresas_exigem_filial_ativa"
AFTER INSERT ON "empresas"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "garantir_filial_ativa_da_empresa"();

CREATE CONSTRAINT TRIGGER "filiais_preservam_filial_ativa"
AFTER INSERT OR UPDATE OR DELETE ON "filiais"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "garantir_filial_ativa_da_empresa"();

GRANT SELECT, INSERT ON TABLE "empresas", "filiais" TO "korus_runtime";
