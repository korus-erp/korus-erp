import assert from "node:assert/strict";
import test from "node:test";
import {
  isNavigationItemActive,
  preserveNavigationSearchParams,
} from "./navigation.ts";

test("preserva somente o contexto autorizado na navegação", () => {
  const current = new URLSearchParams(
    "filialId=11111111-1111-4111-8111-111111111111&busca=telefone&pagina=3",
  );
  assert.equal(
    preserveNavigationSearchParams(
      "/app/produtos",
      current,
      ["filialId"],
    ),
    "/app/produtos?filialId=11111111-1111-4111-8111-111111111111",
  );
  assert.equal(
    isNavigationItemActive(
      "/app/produtos",
      "/app/produtos?filialId=11111111-1111-4111-8111-111111111111",
    ),
    true,
  );
  assert.equal(
    preserveNavigationSearchParams(
      "/app/produtos?origem=menu",
      current,
      [],
    ),
    "/app/produtos?origem=menu",
  );
});
