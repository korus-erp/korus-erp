import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { criarContextoEmpresa } from "../../shell/model/empresa-context.ts";
import { protectedView } from "../../../session/model/protected-view.ts";
import { consultSession } from "../../../session/services/session-service.ts";

// O runner existente executa TS, mas não TSX. Transpile os componentes reais
// e resolva seus imports sem substituir as primitives por mocks.
const require = createRequire(import.meta.url);
const srcRoot = new URL("../../../../", import.meta.url);
function componentModule(sourceUrl: URL): string {
  const compiled = ts.transpileModule(readFileSync(sourceUrl, "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
  }).outputText.replace(/from "([^"]+)"/g, (_match, specifier: string) => {
    if (!specifier.startsWith(".") && !specifier.startsWith("@/")) {
      return `from "${pathToFileURL(require.resolve(specifier)).href}"`;
    }
    const base = specifier.startsWith("@/")
      ? new URL(specifier.slice(2), srcRoot)
      : new URL(specifier, sourceUrl);
    const dependency = [".tsx", ".ts"].map((extension) => new URL(base.href + extension))
      .find((candidate) => existsSync(fileURLToPath(candidate)));
    assert.ok(dependency, `Import não encontrado: ${specifier}`);
    return `from "${componentModule(dependency)}"`;
  });
  return `data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`;
}

const { EmpresaDashboardScreen } = await import(
  componentModule(new URL("./empresa-dashboard-screen.tsx", import.meta.url))
);

test("landing usa empresa e perfil recebidos da sessão autorizada", async () => {
  const identity = {
    usuarioId: "admin-ativado", perfil: "ADMINISTRADOR",
    empresaId: "empresa-autorizada", filialId: null, empresaNomeFantasia: "Loja Centro",
  };
  const session = await consultSession("a".repeat(43), "http://127.0.0.1:3333",
    async () => Response.json(identity));
  assert.equal(session.status, "authenticated");
  if (session.status !== "authenticated") return;
  const view = await protectedView(Promise.resolve(session), "empresa",
    createElement(EmpresaDashboardScreen, { contexto: criarContextoEmpresa(session.identity) }));
  assert.equal(view.status, "allowed");
  if (view.status !== "allowed") return;
  const html = renderToStaticMarkup(view.content);
  assert.match(html, /Loja Centro/);
  assert.doesNotMatch(html, /empresa-autorizada/);
  assert.match(html, /Administrador/);
  assert.match(html, /Todas as filiais/);
  assert.doesNotMatch(html, /admin-ativado/);
});

test("preserva filial recebida e orienta pelo contexto do cabeçalho", () => {
  const contexto = criarContextoEmpresa({
    usuarioId: "admin", perfil: "ADMINISTRADOR", empresaId: "empresa-2", filialId: null,
    empresaNomeFantasia: "Loja Norte", filiaisAtivas: [{ id: "filial-2", nome: "Norte" }],
  }, "filial-2");
  const html = renderToStaticMarkup(createElement(EmpresaDashboardScreen, { contexto }));
  assert.match(html, /Contexto de filial/);
  assert.match(html, /Norte/);
  assert.doesNotMatch(html, /filial-2|empresa-2/);
  assert.match(html, /Use o seletor no cabeçalho/);
  for (const label of ["Filiais", "Usuários", "Estoque", "Vendas", "Ordem de Serviço"]) {
    assert.ok(html.includes(label));
  }
  assert.equal((html.match(/>Indisponível</g) ?? []).length, 5);
  assert.doesNotMatch(html, /Categorias/);
  assert.doesNotMatch(html, /<a\b|<select\b/);
});

test("sessão negada, revogada ou indisponível não expõe a landing empresarial", async () => {
  const content = createElement(EmpresaDashboardScreen, {
    contexto: criarContextoEmpresa({
      usuarioId: "admin", perfil: "ADMINISTRADOR", empresaId: "empresa-privada", filialId: null,
    }),
  });
  for (const status of ["unauthenticated", "forbidden", "unavailable"] as const) {
    const result = await protectedView(Promise.resolve({ status }), "empresa", content);
    assert.notEqual(result.status, "allowed");
    assert.equal("content" in result, false);
  }
});
