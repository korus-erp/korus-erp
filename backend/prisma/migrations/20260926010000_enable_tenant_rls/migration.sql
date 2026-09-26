-- Tenant-owned rows are visible and writable only when their empresa matches
-- the trusted transaction-local context established by the application.
-- The migrator remains explicit because FORCE RLS also subjects table owners
-- to policies; it already owns these objects and is never used by the API.

ALTER TABLE "empresas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "empresas" FORCE ROW LEVEL SECURITY;
CREATE POLICY "empresas_tenant_isolation" ON "empresas"
    FOR ALL TO "korus_runtime"
    USING (
        "id" = current_setting('app.current_empresa_id')::UUID
    )
    WITH CHECK (
        "id" = current_setting('app.current_empresa_id')::UUID
    );
CREATE POLICY "empresas_migrator_all" ON "empresas"
    FOR ALL TO "korus_migrator"
    USING (true)
    WITH CHECK (true);

ALTER TABLE "filiais" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "filiais" FORCE ROW LEVEL SECURITY;
CREATE POLICY "filiais_tenant_isolation" ON "filiais"
    FOR ALL TO "korus_runtime"
    USING (
        "empresa_id" = current_setting('app.current_empresa_id')::UUID
    )
    WITH CHECK (
        "empresa_id" = current_setting('app.current_empresa_id')::UUID
    );
CREATE POLICY "filiais_migrator_all" ON "filiais"
    FOR ALL TO "korus_migrator"
    USING (true)
    WITH CHECK (true);

ALTER TABLE "usuarios" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "usuarios" FORCE ROW LEVEL SECURITY;
CREATE POLICY "usuarios_tenant_isolation" ON "usuarios"
    FOR ALL TO "korus_runtime"
    USING (
        "empresa_id" = current_setting('app.current_empresa_id')::UUID
    )
    WITH CHECK (
        "empresa_id" = current_setting('app.current_empresa_id')::UUID
    );
CREATE POLICY "usuarios_migrator_all" ON "usuarios"
    FOR ALL TO "korus_migrator"
    USING (true)
    WITH CHECK (true);

ALTER TABLE "usuario_credenciais" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "usuario_credenciais" FORCE ROW LEVEL SECURITY;
CREATE POLICY "usuario_credenciais_tenant_isolation" ON "usuario_credenciais"
    FOR ALL TO "korus_runtime"
    USING (
        EXISTS (
            SELECT 1
            FROM "usuarios"
            WHERE "usuarios"."id" = "usuario_credenciais"."usuario_id"
              AND "usuarios"."empresa_id" = current_setting(
                  'app.current_empresa_id'
              )::UUID
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM "usuarios"
            WHERE "usuarios"."id" = "usuario_credenciais"."usuario_id"
              AND "usuarios"."empresa_id" = current_setting(
                  'app.current_empresa_id'
              )::UUID
        )
    );
CREATE POLICY "usuario_credenciais_migrator_all" ON "usuario_credenciais"
    FOR ALL TO "korus_migrator"
    USING (true)
    WITH CHECK (true);

ALTER TABLE "usuario_filial_historico" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "usuario_filial_historico" FORCE ROW LEVEL SECURITY;
CREATE POLICY "usuario_filial_historico_tenant_isolation" ON "usuario_filial_historico"
    FOR ALL TO "korus_runtime"
    USING (
        "empresa_id" = current_setting('app.current_empresa_id')::UUID
        AND EXISTS (
            SELECT 1
            FROM "usuarios"
            WHERE "usuarios"."id" = "usuario_filial_historico"."usuario_id"
              AND "usuarios"."empresa_id" = "usuario_filial_historico"."empresa_id"
        )
    )
    WITH CHECK (
        "empresa_id" = current_setting('app.current_empresa_id')::UUID
        AND EXISTS (
            SELECT 1
            FROM "usuarios"
            WHERE "usuarios"."id" = "usuario_filial_historico"."usuario_id"
              AND "usuarios"."empresa_id" = "usuario_filial_historico"."empresa_id"
        )
    );
CREATE POLICY "usuario_filial_historico_migrator_all" ON "usuario_filial_historico"
    FOR ALL TO "korus_migrator"
    USING (true)
    WITH CHECK (true);

-- Neutralize broader default privileges that may exist in an installation,
-- then restore only the operations used by the current application.
REVOKE ALL ON TABLE
    "empresas",
    "filiais",
    "usuarios",
    "usuario_credenciais",
    "usuario_filial_historico"
FROM "korus_runtime";

GRANT SELECT, INSERT ON TABLE
    "empresas",
    "filiais",
    "usuarios",
    "usuario_filial_historico"
TO "korus_runtime";
GRANT SELECT, INSERT, UPDATE ON TABLE "usuario_credenciais" TO "korus_runtime";
