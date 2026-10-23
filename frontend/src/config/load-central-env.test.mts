import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

import { loadCentralEnv } from "./load-central-env.ts";

test("carrega somente as chaves permitidas da configuração central", () => {
  const directory = mkdtempSync(join(tmpdir(), "korus-env-"));
  const envPath = join(directory, ".env");
  const environment: Record<string, string | undefined> = {};

  try {
    writeFileSync(
      envPath,
      [
        "KORUS_BACKEND_URL=http://backend.example:3333",
        "DATABASE_URL=postgresql://sensitive",
      ].join("\n"),
    );

    loadCentralEnv(pathToFileURL(envPath), ["KORUS_BACKEND_URL"], environment);

    assert.equal(
      environment.KORUS_BACKEND_URL,
      "http://backend.example:3333",
    );
    assert.equal(environment.DATABASE_URL, undefined);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("não sobrescreve configuração fornecida pelo ambiente de execução", () => {
  const directory = mkdtempSync(join(tmpdir(), "korus-env-"));
  const envPath = join(directory, ".env");
  const environment: Record<string, string | undefined> = {
    KORUS_BACKEND_URL: "http://runtime.example:3333",
  };

  try {
    writeFileSync(envPath, "KORUS_BACKEND_URL=http://file.example:3333\n");

    loadCentralEnv(pathToFileURL(envPath), ["KORUS_BACKEND_URL"], environment);

    assert.equal(
      environment.KORUS_BACKEND_URL,
      "http://runtime.example:3333",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
