import assert from "node:assert/strict";
import test from "node:test";
import {
  autorizaAmbiente,
  destinoDoPerfil,
  isIdentidadeAutenticada,
  resolveAccess,
  type IdentidadeAutenticada,
} from "./session.ts";

const identity: IdentidadeAutenticada = {
  usuarioId: "usuario-1",
  perfil: "SUPER_ADMIN",
  empresaId: null,
  filialId: null,
};

test("resolve destinos e ambientes sem misturar os três perfis", () => {
  assert.equal(destinoDoPerfil("SUPER_ADMIN"), "/admin/dashboard");
  assert.equal(destinoDoPerfil("ADMINISTRADOR"), "/app/dashboard");
  assert.equal(destinoDoPerfil("OPERACIONAL"), "/app/dashboard");
  assert.equal(autorizaAmbiente("SUPER_ADMIN", "super-admin"), true);
  assert.equal(autorizaAmbiente("SUPER_ADMIN", "empresa"), false);
  assert.equal(autorizaAmbiente("ADMINISTRADOR", "super-admin"), false);
  assert.equal(autorizaAmbiente("OPERACIONAL", "super-admin"), false);
  assert.equal(autorizaAmbiente("ADMINISTRADOR", "empresa"), true);
  assert.equal(autorizaAmbiente("OPERACIONAL", "empresa"), true);
});

test("somente perfil compatível alcança conteúdo protegido", () => {
  assert.equal(resolveAccess({ status: "authenticated", identity }, "super-admin"), "allowed");
  assert.equal(resolveAccess({ status: "authenticated", identity }, "empresa"), "redirect");
  for (const perfil of ["ADMINISTRADOR", "OPERACIONAL"] as const) {
    const tenantIdentity: IdentidadeAutenticada = {
      usuarioId: "usuario-2", perfil, empresaId: "empresa-1",
      filialId: perfil === "OPERACIONAL" ? "filial-1" : null,
    };
    assert.equal(resolveAccess({ status: "authenticated", identity: tenantIdentity }, "empresa"), "allowed");
    assert.equal(resolveAccess({ status: "authenticated", identity: tenantIdentity }, "super-admin"), "redirect");
  }
  assert.equal(resolveAccess({ status: "unauthenticated" }, "super-admin"), "login");
  assert.equal(resolveAccess({ status: "forbidden" }, "super-admin"), "denied");
  assert.equal(resolveAccess({ status: "unavailable" }, "super-admin"), "unavailable");
});

test("cada destino oficial pertence ao ambiente autorizado do perfil", () => {
  for (const perfil of ["SUPER_ADMIN", "ADMINISTRADOR", "OPERACIONAL"] as const) {
    const destino = destinoDoPerfil(perfil);
    const ambiente = destino.startsWith("/admin/") ? "super-admin" : "empresa";
    assert.equal(autorizaAmbiente(perfil, ambiente), true);
    assert.notEqual(destino, "/login");
  }
});

test("rejeita identidades incompletas e perfis desconhecidos", () => {
  assert.equal(isIdentidadeAutenticada(identity), true);
  assert.equal(isIdentidadeAutenticada({ ...identity, perfil: "ADMINISTRADOR" }), false);
  assert.equal(isIdentidadeAutenticada({ ...identity, perfil: "OUTRO" }), false);
  assert.equal(isIdentidadeAutenticada({ ...identity, usuarioId: null }), false);
  assert.equal(isIdentidadeAutenticada({ ...identity, perfil: "OPERACIONAL", empresaId: "e" }), false);
});
