import assert from "node:assert/strict";
import test from "node:test";
import {
  clearedSessionCookie,
  isActiveSessionSetCookie,
  isClearedSessionSetCookie,
  requiresSecureSessionCookie,
  readSessionToken,
} from "./session-cookie.ts";

test("exige Secure em produção inclusive para encerramento e URL interna HTTP", () => {
  const secure = requiresSecureSessionCookie(new URL("http://localhost"), "production");
  assert.equal(isClearedSessionSetCookie(clearedSessionCookie(false), secure), false);
  assert.equal(isClearedSessionSetCookie(clearedSessionCookie(true), secure), true);
  const active = `korus_session=${"a".repeat(43)}; Path=/; HttpOnly; SameSite=Lax`;
  assert.equal(isActiveSessionSetCookie(active, secure), false);
  assert.equal(isActiveSessionSetCookie(active + "; Secure", secure), true);
});

const token = "a".repeat(43);

test("lê somente um cookie de sessão com token opaco válido", () => {
  assert.equal(readSessionToken(`tema=claro; korus_session=${token}`), token);
  assert.equal(readSessionToken(null), undefined);
  assert.equal(readSessionToken("korus_session=inválido"), undefined);
  assert.equal(
    readSessionToken(`korus_session=${token}; korus_session=${token}`),
    undefined,
  );
});

test("valida cookies ativos e de limpeza com os atributos protegidos", () => {
  assert.equal(
    isActiveSessionSetCookie(
      `korus_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax`,
    ),
    true,
  );
  assert.equal(
    isClearedSessionSetCookie(
      "korus_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax",
    ),
    true,
  );
  assert.equal(
    isClearedSessionSetCookie(
      "korus_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax",
    ),
    true,
  );
  assert.equal(
    isClearedSessionSetCookie(
      "korus_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Domain=example.test",
    ),
    false,
  );
});

test("gera limpeza host-only coerente com HTTP e HTTPS", () => {
  const insecure = clearedSessionCookie(false);
  const secure = clearedSessionCookie(true);
  assert.equal(isClearedSessionSetCookie(insecure), true);
  assert.equal(isClearedSessionSetCookie(secure), true);
  assert.doesNotMatch(insecure, /; Secure/);
  assert.match(secure, /; Secure/);
  assert.doesNotMatch(secure, /Domain=/);
});
