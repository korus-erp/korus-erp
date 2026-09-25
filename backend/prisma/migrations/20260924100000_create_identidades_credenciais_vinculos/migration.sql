-- CreateEnum
CREATE TYPE "usuario_perfil" AS ENUM ('SUPER_ADMIN', 'ADMINISTRADOR', 'OPERACIONAL');

-- CreateEnum
CREATE TYPE "usuario_estado" AS ENUM ('PENDENTE_ATIVACAO', 'ATIVA', 'BLOQUEADA', 'DESATIVADA');

-- CreateTable
CREATE TABLE "usuarios" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "perfil" "usuario_perfil" NOT NULL,
    "estado" "usuario_estado" NOT NULL DEFAULT 'PENDENTE_ATIVACAO',
    "habilitada" BOOLEAN NOT NULL DEFAULT false,
    "empresa_id" UUID,
    "filial_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "usuarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuario_credenciais" (
    "id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "senha_hash" TEXT NOT NULL,
    "algoritmo" TEXT NOT NULL DEFAULT 'scrypt',
    "atualizada_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usuario_credenciais_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuario_filial_historico" (
    "id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "empresa_id" UUID NOT NULL,
    "filial_id" UUID NOT NULL,
    "iniciado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "encerrado_em" TIMESTAMPTZ(3),

    CONSTRAINT "usuario_filial_historico_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_email_key" ON "usuarios"("email");
CREATE INDEX "usuarios_empresa_id_perfil_idx" ON "usuarios"("empresa_id", "perfil");
CREATE INDEX "usuarios_filial_id_idx" ON "usuarios"("filial_id");
CREATE UNIQUE INDEX "usuario_credenciais_usuario_id_key" ON "usuario_credenciais"("usuario_id");
CREATE INDEX "usuario_filial_historico_usuario_id_iniciado_em_idx" ON "usuario_filial_historico"("usuario_id", "iniciado_em");
CREATE INDEX "usuario_filial_historico_empresa_id_filial_id_idx" ON "usuario_filial_historico"("empresa_id", "filial_id");

-- Foreign keys
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_empresa_id_fkey"
    FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_filial_empresa_fkey"
    FOREIGN KEY ("filial_id", "empresa_id") REFERENCES "filiais"("id", "empresa_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "usuario_credenciais" ADD CONSTRAINT "usuario_credenciais_usuario_id_fkey"
    FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "usuario_filial_historico" ADD CONSTRAINT "usuario_filial_historico_usuario_id_fkey"
    FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "usuario_filial_historico" ADD CONSTRAINT "usuario_filial_historico_filial_empresa_fkey"
    FOREIGN KEY ("filial_id", "empresa_id") REFERENCES "filiais"("id", "empresa_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce the three approved profile/vinculo combinations at the database boundary.
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_perfil_vinculo_check"
CHECK (
    ("perfil" = 'SUPER_ADMIN' AND "empresa_id" IS NULL AND "filial_id" IS NULL)
    OR ("perfil" = 'ADMINISTRADOR' AND "empresa_id" IS NOT NULL AND "filial_id" IS NULL)
    OR ("perfil" = 'OPERACIONAL' AND "empresa_id" IS NOT NULL AND "filial_id" IS NOT NULL)
);

ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_estado_habilitacao_check"
CHECK (
    ("estado" <> 'PENDENTE_ATIVACAO' OR "habilitada" = false)
    AND ("estado" <> 'DESATIVADA' OR "habilitada" = false)
);

-- The runtime receives only the persisted hash, never plaintext credentials.
GRANT SELECT, INSERT ON TABLE "usuarios", "usuario_filial_historico" TO "korus_runtime";
GRANT SELECT, INSERT, UPDATE ON TABLE "usuario_credenciais" TO "korus_runtime";
