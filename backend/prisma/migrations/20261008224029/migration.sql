-- RenameForeignKey
ALTER TABLE "usuario_filial_historico" RENAME CONSTRAINT "usuario_filial_historico_filial_empresa_fkey" TO "usuario_filial_historico_filial_id_empresa_id_fkey";

-- RenameForeignKey
ALTER TABLE "usuarios" RENAME CONSTRAINT "usuarios_filial_empresa_fkey" TO "usuarios_filial_id_empresa_id_fkey";
