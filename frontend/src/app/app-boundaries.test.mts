import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readAppFile = (relativePath: string) =>
  readFile(new URL(relativePath, import.meta.url), "utf8");

test("mantém o RootLayout neutro e o shell no boundary do Super Admin", async () => {
  const [rootLayout, superAdminLayout, dashboardPage] = await Promise.all([
    readAppFile("./layout.tsx"),
    readAppFile("./(super-admin)/layout.tsx"),
    readAppFile("./(super-admin)/dashboard/page.tsx"),
  ]);

  assert.doesNotMatch(rootLayout, /SuperAdminShell|features\/super-admin/);
  assert.match(superAdminLayout, /SuperAdminShell/);
  assert.match(dashboardPage, /DashboardScreen/);
});
