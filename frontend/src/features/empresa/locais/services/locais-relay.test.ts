import { describe, expect, it, vi } from "vitest";
import { relayLocais } from "./locais-relay";
const empresa = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const token = "a".repeat(43);
const identity = { usuarioId: filial, perfil: "ADMINISTRADOR", empresaId: empresa, filialId: null };
const base = "http://127.0.0.1:3333";
function request(method = "GET", body?: object, origin = "http://localhost:3000") {
  return new Request(`http://localhost:3000/api/empresa/locais?filialId=${filial}`, {
    method, headers: { cookie: `korus_session=${token}`, origin, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
describe("BFF de locais", () => {
  it("deriva empresa da sessão, encaminha contexto e não armazena resposta em cache", async () => {
    const backend = vi.fn().mockResolvedValueOnce(Response.json(identity)).mockResolvedValueOnce(Response.json({ itens: [], total: 0 }));
    const result = await relayLocais(request(), [], base, backend);
    expect(result.status).toBe(200);
    expect(String(backend.mock.calls[1][0])).toBe(`${base}/empresas/${empresa}/filiais/${filial}/locais`);
    expect(backend.mock.calls[1][1]).toMatchObject({ cache: "no-store", redirect: "error" });
    expect(result.headers.get("Cache-Control")).toBe("no-store");
  });
  it("rejeita origem alheia antes de consultar a sessão", async () => {
    const backend = vi.fn();
    expect((await relayLocais(request("POST", { codigo: "A", descricao: "A" }, "https://outra.example"), [], base, backend)).status).toBe(403);
    expect(backend).not.toHaveBeenCalled();
  });
  it("rejeita Super Admin e filial manipulada pelo operacional", async () => {
    for (const user of [{ ...identity, perfil: "SUPER_ADMIN", empresaId: null },
      { ...identity, perfil: "OPERACIONAL", filialId: empresa }]) {
      const backend = vi.fn().mockResolvedValue(Response.json(user));
      expect((await relayLocais(request(), [], base, backend)).status).toBe(403);
      expect(backend).toHaveBeenCalledTimes(1);
    }
  });
  it("limita caminhos e parâmetros e mascara erros internos", async () => {
    expect((await relayLocais(request(), ["..", "usuarios"], base, vi.fn())).status).toBe(404);
    const backend = vi.fn().mockResolvedValueOnce(Response.json(identity)).mockResolvedValueOnce(Response.json({ sql: "segredo" }, { status: 500 }));
    const result = await relayLocais(request(), [], base, backend);
    expect(result.status).toBe(503); expect(await result.text()).not.toContain("segredo");
    const repetido = new Request(`http://localhost:3000/api/empresa/locais?filialId=${filial}&filialId=${filial}`);
    expect((await relayLocais(repetido, [], base, vi.fn())).status).toBe(400);
  });
  it("mantém cookie e origem somente no servidor ao executar mutação", async () => {
    const backend = vi.fn().mockResolvedValueOnce(Response.json(identity)).mockResolvedValueOnce(Response.json({ id: filial }, { status: 201 }));
    expect((await relayLocais(request("POST", { codigo: "A", descricao: "Local A" }), [], base, backend)).status).toBe(201);
    expect(backend.mock.calls[1][1]).toMatchObject({ method: "POST", headers: { Cookie: `korus_session=${token}`, Origin: "http://localhost:3000" } });
    expect(JSON.parse(backend.mock.calls[1][1].body)).toEqual({ codigo: "A", descricao: "Local A" });
  });
});
