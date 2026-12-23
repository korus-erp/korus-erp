import assert from "node:assert/strict";
import test from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { protectedView } from "./protected-view.ts";
import type { IdentidadeAutenticada, SessionResult } from "./session.ts";

const superAdmin: IdentidadeAutenticada = {
  usuarioId: "super-1", perfil: "SUPER_ADMIN", empresaId: null, filialId: null,
};

function identity(perfil: "ADMINISTRADOR" | "OPERACIONAL"): IdentidadeAutenticada {
  return {
    usuarioId: "tenant-1", perfil, empresaId: "empresa-1",
    filialId: perfil === "OPERACIONAL" ? "filial-1" : null,
  };
}

function Shell({
  children,
  identity,
}: {
  children: ReactNode;
  identity: IdentidadeAutenticada;
}) {
  return createElement(
    "nav",
    { "data-shell": "administrativo", "data-profile": identity.perfil },
    children,
  );
}

function EmpresaShell({
  children,
  identity,
}: {
  children: ReactNode;
  identity: IdentidadeAutenticada;
}) {
  return createElement(
    "nav",
    { "data-shell": "empresa", "data-profile": identity.perfil },
    children,
  );
}

const restricted = createElement("p", null, "Conteúdo restrito");

test("SUPER_ADMIN recebe shell e conteúdo administrativo", async () => {
  const result = await protectedView(
    Promise.resolve({ status: "authenticated", identity: superAdmin }),
    "super-admin", restricted, Shell,
  );
  assert.equal(result.status, "allowed");
  if (result.status !== "allowed") return;
  const html = renderToStaticMarkup(result.content);
  assert.match(html, /data-shell="administrativo"/);
  assert.match(html, /data-profile="SUPER_ADMIN"/);
  assert.match(html, /Conteúdo restrito/);
});

test("ADMINISTRADOR e OPERACIONAL são redirecionados ao ambiente empresarial", async () => {
  for (const perfil of ["ADMINISTRADOR", "OPERACIONAL"] as const) {
    const result = await protectedView(
      Promise.resolve({ status: "authenticated", identity: identity(perfil) }),
      "super-admin", restricted, Shell,
    );
    assert.deepEqual(result, { status: "redirect", destination: "/app/dashboard" });
  }
});

test("sessão expirada ou revogada e backend indisponível não recebem shell", async () => {
  const expired = await protectedView(
    Promise.resolve({ status: "unauthenticated" }), "super-admin", restricted, Shell,
  );
  const revoked = await protectedView(
    Promise.resolve({ status: "unauthenticated" }), "empresa", restricted, EmpresaShell,
  );
  const unavailable = await protectedView(
    Promise.resolve({ status: "unavailable" }), "super-admin", restricted, Shell,
  );
  assert.deepEqual(expired, { status: "login" });
  assert.deepEqual(revoked, { status: "login" });
  assert.deepEqual(unavailable, { status: "unavailable" });
});

test("não renderiza shell nem conteúdo enquanto a autorização está pendente", async () => {
  let complete!: (value: SessionResult) => void;
  const session = new Promise<SessionResult>((resolve) => { complete = resolve; });
  let shellRenders = 0;
  let contentRenders = 0;
  function TrackedShell({ children }: { children: ReactNode }) {
    shellRenders++;
    return createElement("nav", null, children);
  }
  function TrackedContent() {
    contentRenders++;
    return createElement("p", null, "privado");
  }
  const pending = protectedView(
    session, "super-admin", createElement(TrackedContent), TrackedShell,
  );
  await Promise.resolve();
  assert.equal(shellRenders, 0);
  assert.equal(contentRenders, 0);
  complete({ status: "forbidden" });
  assert.deepEqual(await pending, { status: "denied" });
  assert.equal(shellRenders, 0);
  assert.equal(contentRenders, 0);
});

test("o ambiente da empresa preserva os dois perfis e redireciona SUPER_ADMIN", async () => {
  for (const perfil of ["ADMINISTRADOR", "OPERACIONAL"] as const) {
    const result = await protectedView(
      Promise.resolve({ status: "authenticated", identity: identity(perfil) }),
      "empresa", restricted, EmpresaShell,
    );
    assert.equal(result.status, "allowed");
    if (result.status === "allowed") {
      const html = renderToStaticMarkup(result.content);
      assert.match(html, /data-shell="empresa"/);
      assert.match(html, new RegExp(`data-profile="${perfil}"`));
      assert.match(renderToStaticMarkup(result.content), /Conteúdo restrito/);
    }
  }
  assert.deepEqual(await protectedView(
    Promise.resolve({ status: "authenticated", identity: superAdmin }),
    "empresa", restricted, EmpresaShell,
  ), { status: "redirect", destination: "/admin/dashboard" });
});

test("destinos de perfil não produzem loop de redirecionamento", async () => {
  const admin = identity("ADMINISTRADOR");
  const redirectedAdmin = await protectedView(
    Promise.resolve({ status: "authenticated", identity: admin }),
    "super-admin", restricted, Shell,
  );
  assert.deepEqual(redirectedAdmin, {
    status: "redirect",
    destination: "/app/dashboard",
  });
  assert.equal((await protectedView(
    Promise.resolve({ status: "authenticated", identity: admin }),
    "empresa", restricted, EmpresaShell,
  )).status, "allowed");

  const redirectedSuperAdmin = await protectedView(
    Promise.resolve({ status: "authenticated", identity: superAdmin }),
    "empresa", restricted, EmpresaShell,
  );
  assert.deepEqual(redirectedSuperAdmin, {
    status: "redirect",
    destination: "/admin/dashboard",
  });
  assert.equal((await protectedView(
    Promise.resolve({ status: "authenticated", identity: superAdmin }),
    "super-admin", restricted, Shell,
  )).status, "allowed");
});


test("SSR diferencia fotografia vazia, resposta ausente e sessão autorizada", async () => {
  let renderizacoes = 0;
  function TelaOperacional() {
    renderizacoes++;
    return createElement("p", null, "Dados protegidos");
  }
  const tela = createElement(TelaOperacional);
  const base = identity("OPERACIONAL");
  const resolver = (identidade: IdentidadeAutenticada) => protectedView(
    Promise.resolve({ status: "authenticated", identity: identidade }),
    "empresa", tela, undefined, "ORDENS_SERVICO",
  );
  assert.deepEqual(await resolver({ ...base, capacidades: [] }), { status: "module-disabled" });
  assert.deepEqual(await resolver(base), { status: "unavailable" });
  assert.equal(renderizacoes, 0);
  const permitido = await resolver({ ...base, capacidades: ["ORDENS_SERVICO"] });
  assert.equal(permitido.status, "allowed");
  if (permitido.status === "allowed") assert.match(renderToStaticMarkup(permitido.content), /Dados protegidos/);
  assert.equal(renderizacoes, 1);
});
