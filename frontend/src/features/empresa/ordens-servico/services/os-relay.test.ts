import { expect, test, vi } from "vitest";
import { relayOs } from "./os-relay";
const empresa = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", osId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc", base = "http://127.0.0.1:3333", token = "a".repeat(43);
const admin = { usuarioId: osId, perfil: "ADMINISTRADOR", empresaId: empresa, filialId: null, filiaisAtivas: [{ id: filial, nome: "Matriz" }] };
const command = { chaveIdempotencia: osId, cliente: { cpf: "529.982.247-25", nome: "Ana", telefone: "11988887777" }, aparelho: { marca: "Samsung", modelo: null, cor: null, identificadores: [] }, defeitoRelatado: "Tela quebrada", checklist: [{ item: "Tela", condicao: "Trincada", observacao: null }] };
function req(method: string, query: string, body?: unknown, origin = "http://localhost:3000") { return new Request(`http://localhost:3000/api/empresa/ordens-servico${query}`, { method, headers: { cookie: `korus_session=${token}`, origin, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }); }
test("encaminha consulta de filial e consolidada com sessão no servidor", async () => {
  for (const query of [`?filialId=${filial}&pagina=2&busca=Ana`, "?pagina=2"]) {
    const backend = vi.fn().mockResolvedValueOnce(Response.json(admin)).mockResolvedValueOnce(Response.json({ itens: [], total: 0, pagina: 2, limite: 20 }));
    expect((await relayOs(req("GET", query), base, {}, backend)).status).toBe(200);
    expect(String(backend.mock.calls[1][0])).toBe(`${base}/empresas/${empresa}${query.includes("filialId") ? `/filiais/${filial}` : ""}/ordens-servico?${query.includes("filialId") ? "pagina=2&busca=Ana" : "pagina=2"}`);
    expect(backend.mock.calls[1][1].headers.Cookie).toBe(`korus_session=${token}`);
  }
});
test("rejeita CSRF, payload inválido, query arbitrária e perfil sem escopo", async () => {
  const never = vi.fn();
  expect((await relayOs(req("POST", `?filialId=${filial}`, command, "https://other.test"), base, {}, never)).status).toBe(403);
  expect((await relayOs(req("GET", `?filialId=${filial}&extra=1`), base, {}, never)).status).toBe(400);
  expect(never).not.toHaveBeenCalled();
  const backend = vi.fn().mockResolvedValue(Response.json(admin));
  expect((await relayOs(req("POST", `?filialId=${filial}`, { ...command, checklist: [] }), base, {}, backend)).status).toBe(400);
  expect(backend).toHaveBeenCalledTimes(1);
  const operational = { ...admin, perfil: "OPERACIONAL", filialId: osId };
  expect((await relayOs(req("GET", `?filialId=${filial}`), base, {}, vi.fn().mockResolvedValue(Response.json(operational)))).status).toBe(403);
  const operationalHere = { ...admin, perfil: "OPERACIONAL", filialId: filial };
  expect((await relayOs(req("POST", `?filialId=${filial}`, { chaveIdempotencia: osId, tipo: "PRECO_ACORDADO", diagnostico: "Tela", valorTotal: "299.90" }), base, { osId, proposta: true }, vi.fn().mockResolvedValue(Response.json(operationalHere)))).status).toBe(403);
});
test("encaminha abertura idempotente e proposta sem total de orçamento", async () => {
  const proposal = { chaveIdempotencia: osId, tipo: "ORCAMENTO", diagnostico: "Trocar tela", itens: [{ descricao: "Tela", quantidade: 1, valorUnitario: "299.90" }] };
  for (const [body, target] of [[command, {}], [proposal, { osId, proposta: true }]] as const) {
    const backend = vi.fn().mockResolvedValueOnce(Response.json(admin)).mockResolvedValueOnce(Response.json({ repetido: true }, { status: 201 }));
    expect((await relayOs(req("POST", `?filialId=${filial}`, body), base, target, backend)).status).toBe(201);
    expect(JSON.parse(backend.mock.calls[1][1].body)).toEqual(body);
    expect(backend.mock.calls[1][1].headers.Cookie).toBe(`korus_session=${token}`);
  }
});
