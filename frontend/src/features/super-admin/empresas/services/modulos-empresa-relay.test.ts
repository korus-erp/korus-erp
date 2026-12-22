import { expect, it, vi } from "vitest";
import { relayModulosEmpresa } from "./modulos-empresa-relay";

const empresa = "aaaabbbb-cccc-4ddd-8eee-0123456789ab";
const origin = "http://localhost:3000";
const backend = "http://127.0.0.1:3333";
const cookie = "korus_session=" + "a".repeat(43);
const endereco = `${origin}/api/super-admin/empresas/${empresa}/modulos`;
const global = { usuarioId: "super", perfil: "SUPER_ADMIN", filialId: null, empresaId: null, capacidades: [] };
const cfg = { empresaId: empresa, versao: "1", modulos: [
  { codigo: "CLIENTES", habilitado: false, disponivel: true, rotulo: "Clientes", dependencias: [],
    impedimentosAtivacao: [], impedimentosDesativacao: [] },
] };
const lote = { versaoEsperada: "1", alteracoes: [{ codigo: "CLIENTES", habilitado: true }] };

it("consulta com cookie da sessão global e projeta somente o contrato", async () => {
  const send = vi.fn<typeof fetch>(async (destino, options) => {
    if (String(destino).endsWith("/auth/session")) return Response.json(global);
    expect(String(destino)).toBe(`${backend}/super-admin/empresas/${empresa}/modulos`);
    expect(options?.cache).toBe("no-store");
    expect(new Headers(options?.headers).get("cookie")).toBe(cookie);
    return Response.json({ ...cfg, detalheInterno: "remover" });
  });
  const resposta = await relayModulosEmpresa(new Request(endereco, { headers: { cookie } }), empresa, backend, send);
  expect(resposta.status).toBe(200);
  expect(resposta.headers.get("cache-control")).toContain("no-store");
  expect(await resposta.json()).toEqual(cfg);
});

it.each(["ADMINISTRADOR", "OPERACIONAL"])("nega GET e PATCH para %s antes de chamar a rota global", async (perfil) => {
  const send = vi.fn<typeof fetch>(async () => Response.json({
    ...global, perfil, empresaId: empresa, filialId: perfil === "OPERACIONAL" ? empresa : null,
  }));
  for (const metodo of ["GET", "PATCH"]) {
    const patch = metodo === "PATCH";
    const pedido = new Request(endereco, { method: metodo,
      headers: { cookie, origin, "Content-Type": "application/json" }, ...(patch ? { body: JSON.stringify(lote) } : {}),
    });
    expect((await relayModulosEmpresa(pedido, empresa, backend, send)).status).toBe(403);
  }
  expect(send.mock.calls.every(([url]) => String(url).endsWith("/auth/session"))).toBe(true);
});

it("valida origem e preserva o envelope do conflito vindo do backend", async () => {
  const erro = { statusCode: 409, code: "CONFLICT", message: "Configuração alterada.", requestId: "req-41" };
  const send = vi.fn<typeof fetch>(async (destino, options) => {
    if (String(destino).endsWith("/auth/session")) return Response.json(global);
    expect(new Headers(options?.headers).get("origin")).toBe(origin);
    expect(JSON.parse(String(options?.body))).toEqual(lote);
    return Response.json({ ...erro, sql: "excluir" }, { status: 409 });
  });
  const criar = (origem: string) => new Request(endereco, { method: "PATCH",
    headers: { cookie, origin: origem, "Content-Type": "application/json" }, body: JSON.stringify(lote),
  });
  expect((await relayModulosEmpresa(criar("https://invalid.example"), empresa, backend, send)).status).toBe(403);
  expect(send).not.toHaveBeenCalled();
  const resposta = await relayModulosEmpresa(criar(origin), empresa, backend, send);
  expect(resposta.status).toBe(409);
  expect(await resposta.json()).toEqual(erro);
});
