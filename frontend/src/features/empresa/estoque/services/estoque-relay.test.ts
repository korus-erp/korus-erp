import { describe, expect, it, vi } from "vitest";
import { relayEstoque } from "./estoque-relay";
const empresa = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const identity = {
  usuarioId: filial,
  perfil: "ADMINISTRADOR",
  empresaId: empresa,
  filialId: null,
};
const token = "a".repeat(43);
const base = "http://127.0.0.1:3333";
function request(
  method = "GET",
  extra = "",
  origin = "http://localhost:3000",
  body: unknown = { quantidade: 1 },
) {
  return new Request(
    `http://localhost:3000/api/empresa/estoque/movimentos?filialId=${filial}${extra}`,
    {
      method,
      headers: {
        cookie: `korus_session=${token}`,
        origin,
        "content-type": "application/json",
      },
      ...(method !== "GET" ? { body: JSON.stringify(body) } : {}),
    },
  );
}
describe("BFF real de estoque", () => {
  it("deriva empresa da sessão e encaminha filtros e paginação sem cache", async () => {
    const backend = vi
      .fn()
      .mockResolvedValueOnce(Response.json(identity))
      .mockResolvedValueOnce(Response.json({ itens: [], total: 0 }));
    const result = await relayEstoque(
      request("GET", `&localId=${empresa}&pagina=2`),
      ["movimentos"],
      base,
      backend,
    );
    expect(result.status).toBe(200);
    expect(String(backend.mock.calls[1][0])).toBe(
      `${base}/empresas/${empresa}/filiais/${filial}/estoque/movimentos?localId=${empresa}&pagina=2`,
    );
    expect(backend.mock.calls[1][1]).toMatchObject({
      cache: "no-store",
      redirect: "error",
    });
    expect(result.headers.get("Cache-Control")).toBe("no-store");
  });
  it("mantém chave idempotente, unidades e local no comando; cookie fica no servidor", async () => {
    const body = {
      chaveIdempotencia: empresa,
      unidadesIds: [filial],
      localId: filial,
    };
    const backend = vi
      .fn()
      .mockResolvedValueOnce(Response.json(identity))
      .mockResolvedValueOnce(
        Response.json({ repetido: true }, { status: 201 }),
      );
    const result = await relayEstoque(
      request("POST", "", undefined, body),
      ["movimentos"],
      base,
      backend,
    );
    expect(result.status).toBe(201);
    expect(JSON.parse(backend.mock.calls[1][1].body)).toEqual(body);
    expect(backend.mock.calls[1][1].headers).toMatchObject({
      Cookie: `korus_session=${token}`,
      Origin: "http://localhost:3000",
    });
    expect(result.headers.has("set-cookie")).toBe(false);
  });
  it("rejeita CSRF, caminho arbitrário, parâmetro desconhecido e repetido antes de acessar backend", async () => {
    const backend = vi.fn();
    expect(
      (
        await relayEstoque(
          request("POST", "", "https://alheio.test"),
          ["movimentos"],
          base,
          backend,
        )
      ).status,
    ).toBe(403);
    expect(
      (await relayEstoque(request(), ["..", "usuarios"], base, backend)).status,
    ).toBe(404);
    expect(
      (
        await relayEstoque(
          request("GET", "&empresaId=x"),
          ["saldos"],
          base,
          backend,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await relayEstoque(
          request("GET", `&filialId=${filial}`),
          ["saldos"],
          base,
          backend,
        )
      ).status,
    ).toBe(400);
    expect(backend).not.toHaveBeenCalled();
  });
  it("barra Super Admin e filial alheia do operacional", async () => {
    for (const user of [
      { ...identity, perfil: "SUPER_ADMIN", empresaId: null },
      { ...identity, perfil: "OPERACIONAL", filialId: empresa },
    ]) {
      const backend = vi.fn().mockResolvedValue(Response.json(user));
      expect(
        (await relayEstoque(request(), ["saldos"], base, backend)).status,
      ).toBe(403);
      expect(backend).toHaveBeenCalledTimes(1);
    }
  });
  it("permite diagnóstico no escopo e não expõe confirmação de reconciliação", async () => {
    const backend = vi
      .fn()
      .mockResolvedValueOnce(Response.json(identity))
      .mockResolvedValueOnce(Response.json({ coerente: false }));
    expect(
      (await relayEstoque(request(), ["reconciliacao", empresa], base, backend))
        .status,
    ).toBe(200);
    expect(
      (
        await relayEstoque(
          request("POST"),
          ["reconciliacao", empresa],
          base,
          backend,
        )
      ).status,
    ).toBe(404);
  });
  it("mascara falha interna, preserva conflito e rejeita corpo excessivo", async () => {
    for (const status of [500, 409]) {
      const backend = vi
        .fn()
        .mockResolvedValueOnce(Response.json(identity))
        .mockResolvedValueOnce(Response.json({ sql: "segredo" }, { status }));
      const result = await relayEstoque(
        request(),
        ["movimentos"],
        base,
        backend,
      );
      expect(result.status).toBe(status === 500 ? 503 : status);
      expect(await result.text()).not.toContain("segredo");
    }
    const backend = vi.fn().mockResolvedValue(Response.json(identity));
    expect(
      (
        await relayEstoque(
          request("POST", "", undefined, { observacao: "a".repeat(70000) }),
          ["movimentos"],
          base,
          backend,
        )
      ).status,
    ).toBe(400);
    expect(backend).toHaveBeenCalledTimes(1);
  });
});
