import { expect, test, vi } from "vitest";
import { relayOs } from "./os-relay";
const empresa = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", osId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc", usoId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd", base = "http://127.0.0.1:3333", token = "a".repeat(43);
const admin = { usuarioId: osId, perfil: "ADMINISTRADOR", empresaId: empresa, filialId: null, filiaisAtivas: [{ id: filial, nome: "Matriz" }] };
const command = { chaveIdempotencia: osId, cliente: { cpf: "529.982.247-25", nome: "Ana", telefone: "11988887777" }, aparelho: { marca: "Samsung", modelo: null, cor: null, identificadores: [] }, defeitoRelatado: "Tela quebrada", checklist: [{ item: "Tela", condicao: "Trincada", observacao: null }] };
const now = "2026-11-16T12:00:00.000Z";
function req(method: string, query: string, body?: unknown, origin = "http://localhost:3000") { return new Request(`http://localhost:3000/api/empresa/ordens-servico${query}`, { method, headers: { cookie: `korus_session=${token}`, origin, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }); }
test("encaminha consulta de filial e consolidada com sessão no servidor", async () => {
  for (const query of [`?filialId=${filial}&pagina=2`, "?pagina=2"]) {
    const backend = vi.fn().mockResolvedValueOnce(Response.json(admin)).mockResolvedValueOnce(Response.json({ itens: [], total: 0, pagina: 2, limite: 20 }));
    expect((await relayOs(req("GET", query), base, { kind: "lista" }, backend)).status).toBe(200);
    expect(String(backend.mock.calls[1][0])).toBe(`${base}/empresas/${empresa}${query.includes("filialId") ? `/filiais/${filial}` : ""}/ordens-servico?pagina=2`);
    expect(backend.mock.calls[1][1].headers.Cookie).toBe(`korus_session=${token}`);
  }
});
test("encaminha CPF e busca por JSON somente dentro do contexto autorizado", async () => {
  const filtros = { cpf: "52998224725", busca: "Ana", pagina: "2" };
  for (const contexto of [filial, null]) {
    const backend = vi.fn().mockResolvedValueOnce(Response.json(admin)).mockResolvedValueOnce(Response.json({ itens: [] }));
    const request = req("POST", `/busca${contexto ? `?filialId=${contexto}` : ""}`, filtros);
    const response = await relayOs(request, base, { kind: "busca" }, backend);
    expect(response.status).toBe(200);
    expect(String(backend.mock.calls[1][0])).toBe(`${base}/empresas/${empresa}${contexto ? `/filiais/${contexto}` : ""}/ordens-servico/busca`);
    const options = backend.mock.calls[1][1];
    expect(options).toMatchObject({ method: "POST", cache: "no-store", headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" } });
    expect(JSON.parse(options.body)).toEqual(filtros);
  }
  const noBackend = vi.fn();
  expect((await relayOs(req("GET", "?cpf=52998224725"), base, { kind: "lista" }, noBackend)).status).toBe(400);
  expect((await relayOs(req("POST", "/busca", filtros, "https://other.test"), base, { kind: "busca" }, noBackend)).status).toBe(403);
  expect(noBackend).not.toHaveBeenCalled();
});
test("rejeita CSRF, payload inválido, query arbitrária e perfil sem escopo", async () => {
  const never = vi.fn();
  expect((await relayOs(req("POST", `?filialId=${filial}`, command, "https://other.test"), base, { kind: "lista" }, never)).status).toBe(403);
  expect((await relayOs(req("GET", `?filialId=${filial}&extra=1`), base, { kind: "lista" }, never)).status).toBe(400);
  expect((await relayOs(req("GET", `?filialId=${filial}&extra=1`), base, { kind: "lista" }, never)).headers.get("Cache-Control")).toBe("no-store");
  expect(never).not.toHaveBeenCalled();
  const backend = vi.fn().mockResolvedValue(Response.json(admin));
  expect((await relayOs(req("POST", `?filialId=${filial}`, { ...command, checklist: [] }), base, { kind: "lista" }, backend)).status).toBe(400);
  expect(backend).toHaveBeenCalledTimes(1);
  const operational = { ...admin, perfil: "OPERACIONAL", filialId: osId };
  expect((await relayOs(req("GET", `?filialId=${filial}`), base, { kind: "lista" }, vi.fn().mockResolvedValue(Response.json(operational)))).status).toBe(403);
  const operationalHere = { ...admin, perfil: "OPERACIONAL", filialId: filial };
  expect((await relayOs(req("POST", `?filialId=${filial}`, { chaveIdempotencia: osId, tipo: "PRECO_ACORDADO", diagnostico: "Tela", valorTotal: "299.90" }), base, { kind: "proposta", osId }, vi.fn().mockResolvedValueOnce(Response.json(operationalHere)).mockResolvedValueOnce(Response.json({ repetido: true }, { status: 201 })))).status).toBe(201);
  expect((await relayOs(req("GET", `?filialId=${filial}`), base, { kind: "lista" }, vi.fn().mockResolvedValue(Response.json({ ...admin, perfil: "SUPER_ADMIN", empresaId: null, filialId: null })))).status).toBe(403);
});
test("encaminha abertura idempotente e proposta sem total de orçamento", async () => {
  const proposal = { chaveIdempotencia: osId, tipo: "ORCAMENTO", diagnostico: "Trocar tela", itens: [{ descricao: "Tela", quantidade: 1, valorUnitario: "299.90" }] };
  for (const [body, target] of [[command, { kind: "lista" }], [proposal, { kind: "proposta", osId }]] as const) {
    const backend = vi.fn().mockResolvedValueOnce(Response.json(admin)).mockResolvedValueOnce(Response.json({ repetido: true }, { status: 201 }));
    expect((await relayOs(req("POST", `?filialId=${filial}`, body), base, target, backend)).status).toBe(201);
    expect(JSON.parse(backend.mock.calls[1][1].body)).toEqual(body);
    expect(backend.mock.calls[1][1].headers.Cookie).toBe(`korus_session=${token}`);
  }
});
test("expõe peças e pagamentos somente como leitura e com filial obrigatória", async () => {
  const pecas = { itens: [{ uso: { id: usoId, numeroVersao: 1, ocorridoEm: now, produtoId: osId, atorUsuarioId: osId }, produto: { id: osId, nome: "Tela" }, local: { id: osId, codigo: "A1", descricao: "Prateleira" }, quantidadeAplicada: 1, quantidadeEstornada: 0, quantidadeDevolvida: 0, quantidadeInapta: 0, quantidadePendente: 0 }], resumo: { quantidadeUtilizada: 1, quantidadeEstornada: 0, quantidadeAplicada: 1, quantidadeDevolvida: 0, quantidadeInapta: 0, quantidadePendente: 0 }, total: 1, pagina: 1, limite: 20, limiteHistorico: 20 };
  const backend = vi.fn().mockResolvedValueOnce(Response.json(admin)).mockResolvedValueOnce(Response.json(pecas));
  const response = await relayOs(req("GET", `?filialId=${filial}&pagina=1&limiteHistorico=20`), base, { kind: "pecas", osId }, backend);
  const projected = await response.json();
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(projected).toEqual({ itens: [{ usoId, numeroVersao: 1, ocorridoEm: now, produtoNome: "Tela", localDescricao: "Prateleira", quantidadeAplicada: 1, quantidadeEstornada: 0, quantidadeDevolvida: 0, quantidadeInapta: 0, quantidadePendente: 0 }], resumo: pecas.resumo, total: 1, pagina: 1, limite: 20, limiteHistorico: 20 });
  expect(projected.itens[0]).not.toHaveProperty("produto");
  expect(String(backend.mock.calls[1][0])).toContain(`/filiais/${filial}/ordens-servico/${osId}/pecas?pagina=1&limiteHistorico=20`);
  expect((await relayOs(req("GET", `?`), base, { kind: "pecas", osId }, vi.fn())).status).toBe(400);
  expect((await relayOs(req("GET", `?`), base, { kind: "pagamentos", osId }, vi.fn())).status).toBe(400);
  expect((await relayOs(req("GET", `?filialId=${filial}`), base, { kind: "pecas", osId: "x" }, vi.fn())).status).toBe(400);
  expect((await relayOs(req("PUT", `?filialId=${filial}`, command), base, { kind: "lista" }, vi.fn())).status).toBe(405);
  expect((await relayOs(req("DELETE", `?filialId=${filial}`), base, { kind: "proposta", osId }, vi.fn())).status).toBe(405);
  expect((await relayOs(req("POST", `?filialId=${filial}`, command), base, { kind: "pecas", osId }, vi.fn())).status).toBe(405);
  expect((await relayOs(req("POST", `?filialId=${filial}`, command), base, { kind: "pagamentos", osId }, vi.fn())).status).toBe(405);
  expect((await relayOs(req("GET", `?filialId=${filial}&extra=1`), base, { kind: "pecas", osId }, vi.fn())).status).toBe(400);
  expect((await relayOs(req("GET", `?filialId=${filial}&extra=1`), base, { kind: "pagamentos", osId }, vi.fn())).status).toBe(400);
  expect((await relayOs(req("GET", `?filialId=${filial}&limiteHistorico=101`), base, { kind: "pecas", osId }, vi.fn())).status).toBe(400);
  expect((await relayOs(req("GET", `?filialId=${filial}`), base, { kind: "pecas", osId }, vi.fn().mockResolvedValue(Response.json({ ...admin, filiaisAtivas: undefined })))).status).toBe(403);
  const other = "ffffffff-ffff-4fff-8fff-ffffffffffff";
  const otherBackend = vi.fn().mockResolvedValueOnce(Response.json(admin));
  expect((await relayOs(req("GET", `?filialId=${other}`), base, { kind: "lista" }, otherBackend)).status).toBe(403);
  expect(otherBackend).toHaveBeenCalledTimes(1);
  const detailBackend = vi.fn().mockResolvedValueOnce(Response.json(admin)).mockResolvedValueOnce(Response.json({ id: osId }));
  expect((await relayOs(req("GET", `?filialId=${filial}`), base, { kind: "detalhe", osId }, detailBackend)).status).toBe(200);
  expect(String(detailBackend.mock.calls[1][0])).toContain(`/filiais/${filial}/ordens-servico/${osId}`);
  expect((await relayOs(req("GET", `?filialId=${other}`), base, { kind: "detalhe", osId }, vi.fn().mockResolvedValue(Response.json(admin)))).status).toBe(403);
  expect((await relayOs(req("GET", `?filialId=${filial}`), base, { kind: "detalhe", osId }, vi.fn().mockResolvedValue(Response.json({ ...admin, perfil: "OPERACIONAL", filialId: other })))).status).toBe(403);
  expect((await relayOs(req("GET", `?filialId=${filial}`), base, { kind: "detalhe", osId }, vi.fn().mockResolvedValue(Response.json({ ...admin, perfil: "SUPER_ADMIN", empresaId: null, filialId: null })))).status).toBe(403);
  expect((await relayOs(req("GET", `?filialId=${filial}`), base, { kind: "pecas", osId }, vi.fn().mockResolvedValue(Response.json({ ...admin, perfil: "SUPER_ADMIN", empresaId: null, filialId: null })))).status).toBe(403);
  expect((await relayOs(req("GET", `?filialId=${filial}`), base, { kind: "pagamentos", osId }, vi.fn().mockResolvedValue(Response.json({ ...admin, perfil: "SUPER_ADMIN", empresaId: null, filialId: null })))).status).toBe(403);
  const pagamentos = { pagamentos: [{ id: osId, meio: "PIX", valor: "10.00", ocorridoEm: now, atorUsuarioId: osId }], valorTotal: "20.00", totalPago: "10.00", saldoRestante: "10.00" };
  const payBackend = vi.fn().mockResolvedValueOnce(Response.json(admin)).mockResolvedValueOnce(Response.json(pagamentos));
  const payResponse = await relayOs(req("GET", `?filialId=${filial}`), base, { kind: "pagamentos", osId }, payBackend);
  expect(payResponse.headers.get("Cache-Control")).toBe("no-store");
  expect(await payResponse.json()).toEqual({ pagamentos: [{ id: osId, meio: "PIX", valor: "10.00", ocorridoEm: now }], valorTotal: "20.00", totalPago: "10.00", saldoRestante: "10.00" });
});
