import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";

import { loadCentralEnv } from "./load-central-env.ts";
import { developmentHostnames } from "./development-origins.ts";

test("origens de desenvolvimento usam hostname sem protocolo ou porta", () => {
  assert.deepEqual(developmentHostnames("http://localhost:3000, http://192.168.1.111:3000,https://example.test:443,http://192.168.1.111:4000"), ["localhost", "192.168.1.111", "example.test"]);
});

test("configuração ausente ou inválida não libera origens genéricas", () => {
  assert.deepEqual(developmentHostnames(undefined), []);
  assert.deepEqual(developmentHostnames("*,invalid,ftp://example.test,http://user:password@example.test,http://example.test/path"), []);
});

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

test("next.config carrega LOGIN_RATE_LIMIT_ENABLED apenas no servidor, sem NEXT_PUBLIC_ ou nextConfig.env", () => {
  const nextConfigSource = readFileSync(
    new URL("../../next.config.ts", import.meta.url),
    "utf8",
  );
  assert.match(nextConfigSource, /"LOGIN_RATE_LIMIT_ENABLED"/);
  assert.doesNotMatch(nextConfigSource, /NEXT_PUBLIC_/);
  assert.doesNotMatch(nextConfigSource, /\benv\s*:/);
  assert.doesNotMatch(nextConfigSource, /DATABASE_URL|LOGIN_RATE_LIMIT_HMAC_SECRET/);
});
