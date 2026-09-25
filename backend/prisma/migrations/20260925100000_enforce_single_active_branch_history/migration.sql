-- PostgreSQL partial indexes are not representable in the Prisma schema.
-- Preserve completed history while allowing at most one active branch link per user.
CREATE UNIQUE INDEX "usuario_filial_historico_usuario_ativo_key"
ON "usuario_filial_historico"("usuario_id")
WHERE "encerrado_em" IS NULL;
