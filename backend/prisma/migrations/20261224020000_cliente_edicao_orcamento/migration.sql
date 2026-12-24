ALTER TABLE "edicoes_orcamento"
  ADD COLUMN "cliente_id" UUID,
  ADD CONSTRAINT "edicoes_orcamento_cliente_id_empresa_id_fkey"
    FOREIGN KEY ("cliente_id", "empresa_id") REFERENCES "clientes" ("id", "empresa_id")
    ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE INDEX "edicoes_orcamento_cliente_id_empresa_id_idx"
  ON "edicoes_orcamento" ("cliente_id", "empresa_id");
