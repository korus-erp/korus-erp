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

function consultar(filial: string, origem = origin, filtro: Record<string, unknown> = { tipo: "produto", produtoId }) {
  return new Request(origin + "/api/empresa/pdv/consulta?filialId=" + filial, {
    method: "POST", headers: { cookie, origin: origem, "content-type": "application/json" }, body: JSON.stringify(filtro),
  });
}

test("B04 preserva a origem do carrinho e o conflito ao remover uma linha protegida", async () => {
  const vendaId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const itemId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const itens = [{ id: itemId, origem: "ORCAMENTO" }, { origem: "ADICIONAL" }];
  const path = origin + "/api/empresa/pdv/" + vendaId;
  const query = "?filialId=" + filialId;
  const send = vi.fn<typeof fetch>(async (url, options) => {
    if (String(url) === base + "/auth/session") return Response.json(sessao);
    if (options?.method === "DELETE") {
      expect(String(url)).toBe(`${base}/empresas/${empresaId}/filiais/${filialId}/vendas/${vendaId}/itens/${itemId}`);
      expect(new Headers(options.headers).get("idempotency-key")).toBe(produtoId);
      return Response.json({ code: "CONFLICT" }, { status: 409 });
    }
    return Response.json({ itens });
  });
  const detalhe = await relayPdv(new Request(path + query, { headers: { cookie } }), base, [vendaId], send);
  expect(await detalhe.json()).toEqual({ itens });
  const remover = new Request(path + "/itens/" + itemId + query, {
    method: "DELETE", headers: { cookie, origin, "Idempotency-Key": produtoId, "X-Versao-Esperada": "2" },
  });
  expect((await relayPdv(remover, base, [vendaId, "itens", itemId], send)).status).toBe(409);
});

test.each([
  ["codigo", "produtos", "codigoBarras"],
  ["imei", "unidades-fisicas", "imei"],
  ["nome", "produtos", "busca"],
] as const)("encaminha termo de 15 dígitos somente no corpo durante a busca por %s", async (tipo, recurso, campo) => {
  const imei = "490154203237518";
  const request = consultar(filialId, origin, { tipo, termo: imei, pagina: 2 });
  expect(request.url).not.toContain(imei);
  const send = vi.fn<typeof fetch>(async (url, options) => {
    if (String(url) === base + "/auth/session") return Response.json(sessao);
    expect(String(url)).toBe(`${base}/empresas/${empresaId}/filiais/${filialId}/${recurso}/busca`);
    expect(options?.method).toBe("POST");
    expect(new Headers(options?.headers).get("origin")).toBe(origin);
    expect(new Headers(options?.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(options?.body))).toEqual({ [campo]: imei, pagina: "2", limite: "50" });
    return Response.json({ itens: [], total: 0, pagina: 2, limite: 50 });
  });
  expect((await relayPdv(request, base, ["consulta"], send)).status).toBe(200);
});

test("consulta de produto do PDV devolve a projeção comercial sem custo", async () => {
  const send = vi.fn<typeof fetch>(async (url, options) => {
    if (String(url) === base + "/auth/session") return Response.json(sessao);
    expect(String(url)).toBe([base, "empresas", empresaId, "filiais", filialId, "produtos", produtoId].join("/") + "?paraVenda=true");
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

test("encaminha conclusão com o conteúdo e a chave originais", async () => {
  const body = { versaoEsperada: 3, chaveIdempotencia: produtoId, pagamentos: [] };
  const send = vi.fn<typeof fetch>(async (url, options) => {
    if (String(url) === base + "/auth/session") return Response.json(sessao);
    expect(String(url)).toBe(`${base}/empresas/${empresaId}/filiais/${filialId}/vendas/${produtoId}/conclusao`);
    expect(JSON.parse(String(options?.body))).toEqual(body);
    return Response.json({ venda: { estado: "CONCLUIDA" }, repetida: false });
  });
  const request = new Request(`${origin}/api/empresa/pdv/${produtoId}/conclusao?filialId=${filialId}`, {
    method: "POST", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(body),
  });
  expect((await relayPdv(request, base, [produtoId, "conclusao"], send)).status).toBe(200);
});

test("operacional não acessa a fila administrativa", async () => {
  const send = vi.fn<typeof fetch>(async () => Response.json(sessao));
  const request = new Request(`${origin}/api/empresa/pdv/aprovacoes?filialId=${filialId}&estado=PENDENTE&pagina=1&limite=10`, { headers: { cookie } });
  expect((await relayPdv(request, base, ["aprovacoes"], send)).status).toBe(403);
  expect(send).toHaveBeenCalledTimes(1);
});

test("histórico encaminha filtros da filial sem expor documento na URL", async () => {
  const send = vi.fn<typeof fetch>(async (url) => {
    if (String(url) === base + "/auth/session") return Response.json(sessao);
    const destino = new URL(String(url));
    expect(destino.pathname).toBe(`/empresas/${empresaId}/filiais/${filialId}/vendas`);
    expect(destino.searchParams.get("inicio")).toBe("2026-12-01");
    expect(destino.searchParams.has("filialId")).toBe(false);
    return Response.json({ itens: [], total: 0, pagina: 1, limite: 20 });
  });
  const request = new Request(`${origin}/api/empresa/pdv?filialId=${filialId}&inicio=2026-12-01&estado=CONCLUIDA`, { headers: { cookie } });
  expect((await relayPdv(request, base, [], send)).status).toBe(200);
});

test("pós-venda permite consulta operacional e restringe escrita ao administrador", async () => {
  const send = vi.fn<typeof fetch>(async url => Response.json(String(url).endsWith("/auth/session") ? sessao : { itens: [], total: 0 }));
  const consulta = new Request(`${origin}/api/empresa/pdv/${produtoId}/historico?filialId=${filialId}&pagina=2`, { headers: { cookie } });
  expect((await relayPdv(consulta, base, [produtoId, "historico"], send)).status).toBe(200);
  const request = new Request(`${origin}/api/empresa/pdv/${produtoId}/devolucoes?filialId=${filialId}`, {
    method: "POST", headers: { cookie, origin, "content-type": "application/json" }, body: "{}",
  });
  expect((await relayPdv(request, base, [produtoId, "devolucoes"], send)).status).toBe(403);
});

test("B05 encaminha justificativa no corpo e preserva exigência de decisão por divergência", async () => {
  const body = { versaoEsperada: 3, chaveIdempotencia: produtoId, justificativa: "Oferta de balcão" };
  const carrinho = { divergenciaPrecoOrcamento: true, exigeAprovacao: true, estadoAprovacao: "PENDENTE" };
  const send = vi.fn<typeof fetch>(async (url, options) => {
    if (String(url) === base + "/auth/session") return Response.json(sessao);
    expect(String(url)).toBe(`${base}/empresas/${empresaId}/filiais/${filialId}/vendas/${produtoId}/aprovacoes`);
    expect(JSON.parse(String(options?.body))).toEqual(body);
    return Response.json({ carrinho }, { status: 201 });
  });
  const request = new Request(`${origin}/api/empresa/pdv/${produtoId}/aprovacoes?filialId=${filialId}`, {
    method: "POST", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const resposta = await relayPdv(request, base, [produtoId, "aprovacoes"], send);
  expect(resposta.status).toBe(201);
  expect(await resposta.json()).toEqual({ carrinho });
});
