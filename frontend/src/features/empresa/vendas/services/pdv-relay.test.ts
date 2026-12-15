import { expect, test, vi } from "vitest";
import { relayPdv } from "./pdv-relay";

const empresaId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const filialId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const produtoId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const base = "http://127.0.0.1:3333";
const origin = "http://localhost:3000";
const cookie = "korus_session=" + "a".repeat(43);
const sessao = { perfil: "OPERACIONAL", usuarioId: produtoId, empresaId, filialId };
const produto = { id: produtoId, nome: "Celular", codigoBarras: null, precoVenda: "299.00", controleEstoque: "UNIDADES" };

function consultar(filial: string, origem = origin, filtro = { tipo: "produto", produtoId }) {
  return new Request(origin + "/api/empresa/pdv/consulta?filialId=" + filial, {
    method: "POST", headers: { cookie, origin: origem, "content-type": "application/json" }, body: JSON.stringify(filtro),
  });
}

test("consulta de produto do PDV devolve a projeção comercial sem custo", async () => {
  const send = vi.fn<typeof fetch>(async (url, options) => {
    if (String(url) === base + "/auth/session") return Response.json(sessao);
    expect(String(url)).toBe([base, "empresas", empresaId, "filiais", filialId, "produtos", produtoId].join("/"));
    expect(options?.method).toBe("GET");
    expect(new Headers(options?.headers).get("cookie")).toBe(cookie);
    return Response.json({ ...produto, precoCusto: "100.00", empresaId });
  });
  const response = await relayPdv(consultar(filialId), base, ["consulta"], send);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual(produto);
});

test("bloqueia uma origem divergente e uma filial fora da sessão", async () => {
  const send = vi.fn<typeof fetch>(async () => Response.json(sessao));
  expect((await relayPdv(consultar(filialId, "https://outra.example"), base, ["consulta"], send)).status).toBe(403);
  expect(send).not.toHaveBeenCalled();
  expect((await relayPdv(consultar(produtoId), base, ["consulta"], send)).status).toBe(403);
  expect(send).toHaveBeenCalledTimes(1);
});
