import { expect, test, vi } from "vitest";
import { abrirOs, consultarOs, consultarPagamentos, listarOs, listarPecas, listarPecasDocumento, mensagemDocumento, OsRequestError, publicarProposta } from "./os-http";
const filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", osId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
test("consulta listagem com filtros, paginação e contexto consolidado", async () => {
  for (const context of [filial, null]) {
    const request = vi.fn<typeof fetch>(async () => Response.json({ itens: [], total: 0, pagina: 2, limite: 20 }));
    const filtros = { pagina: "2", situacao: "RECEBIDA", busca: "Ana", cpf: "52998224725" };
    expect((await listarOs(context, new URLSearchParams(filtros), request)).pagina).toBe(2);
    const [url, options] = request.mock.calls[0];
    expect(String(url)).toBe(`/api/empresa/ordens-servico/busca${context ? `?filialId=${context}` : ""}`);
    expect(options?.method).toBe("POST");
    expect(JSON.parse(String(options?.body))).toEqual(filtros);
  }
});
test("não aceita projeções inesperadas ou falhas de API como dados reais", async () => {
  await expect(listarOs(filial, new URLSearchParams(), vi.fn(async () => Response.json({ itens: [{ id: "fake" }], total: 1, pagina: 1, limite: 20 })))).rejects.toMatchObject({ kind: "unexpected" });
  await expect(consultarOs(filial, osId, vi.fn(async () => Response.json({ id: osId })))).rejects.toMatchObject({ kind: "unexpected" });
  await expect(listarOs(filial, new URLSearchParams(), vi.fn(async () => Response.json({}, { status: 403 })))).rejects.toMatchObject({ kind: "forbidden" });
  await expect(listarOs(filial, new URLSearchParams(), vi.fn(async () => { throw new Error("offline"); }))).rejects.toBeInstanceOf(OsRequestError);
  for (const [status, kind] of [[400, "invalid"], [401, "unauthenticated"], [404, "not-found"], [409, "conflict"]] as const) {
    await expect(listarOs(filial, new URLSearchParams(), vi.fn(async () => Response.json({}, { status })))).rejects.toMatchObject({ kind });
  }
});
test("publica orçamento sem valorTotal e preço acordado sem itens", async () => {
  const response = { proposta: { id: osId, osId, numeroVersao: 1, situacao: "AGUARDANDO_DECISAO", tipo: "ORCAMENTO", diagnostico: "Tela", itens: [], valorTotal: "299.90", condicoes: null, condicoesGarantia: null, criadaEm: new Date().toISOString() }, ordemServicoSituacao: "AGUARDANDO_DECISAO", repetido: true };
  const request = vi.fn<typeof fetch>(async () => Response.json(response, { status: 201 }));
  await publicarProposta(filial, osId, { chaveIdempotencia: osId, tipo: "ORCAMENTO", diagnostico: "Tela", itens: [{ descricao: "Tela", quantidade: 1, valorUnitario: "299.90" }] }, request);
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).not.toHaveProperty("valorTotal");
  expect(request.mock.calls[0][1]).toMatchObject({ method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" } });
  await publicarProposta(filial, osId, { chaveIdempotencia: osId, tipo: "PRECO_ACORDADO", diagnostico: "Tela", valorTotal: "299.90" }, request);
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).not.toHaveProperty("itens");
});
test("aceita abertura repetida e detalhe com recibo e propostas persistidos", async () => {
  const created = "2026-11-12T12:00:00.000Z";
  const receipt = { versao: 1, geradoEm: created, conteudo: { situacao: "RECEBIDA" } };
  const os = { id: osId, empresaId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", filialId: filial, situacao: "RECEBIDA", motivoEncerramento: null, conclusao: null, garantia: null, retirada: null, cliente: { cpf: "52998224725", nome: "Ana", telefone: "11988887777" }, aparelho: { marca: "Samsung", modelo: null, cor: null, identificadores: [] }, defeitoRelatado: "Tela quebrada", checklistEstruturaVersao: 1, checklist: [{ item: "Tela", condicao: "Trincada", observacao: null }], custodia: [{ tipo: "RECEBIMENTO_FILIAL", observacao: null, ocorridoEm: created }], recibo: receipt, criadaEm: created, atualizadaEm: created };
  const input = { chaveIdempotencia: osId, cliente: { cpf: os.cliente.cpf, nome: os.cliente.nome, telefone: os.cliente.telefone }, aparelho: os.aparelho, defeitoRelatado: os.defeitoRelatado, checklist: os.checklist };
  const opening = vi.fn<typeof fetch>(async () => Response.json({ ordemServico: os, repetido: true }, { status: 201 }));
  expect((await abrirOs(filial, input, opening)).repetido).toBe(true);
  expect(JSON.parse(String(opening.mock.calls[0][1]?.body)).chaveIdempotencia).toBe(osId);
  const detail = vi.fn<typeof fetch>(async () => Response.json({ ...os, propostas: [], propostaVigente: null, recibos: [receipt] }));
  const result = await consultarOs(filial, osId, detail);
  expect(result.recibos[0].conteudo).toEqual(receipt.conteudo);
});
test("consulta peças e pagamentos e rejeita projeções inesperadas", async () => {
  const now = "2026-11-16T12:00:00.000Z";
  const pecas = { itens: [{ usoId: osId, numeroVersao: 1, ocorridoEm: now, produtoNome: "Tela", localDescricao: "Prateleira", quantidadeAplicada: 1, quantidadeEstornada: 0, quantidadeDevolvida: 0, quantidadeInapta: 0, quantidadePendente: 0 }], resumo: { quantidadeUtilizada: 1, quantidadeEstornada: 0, quantidadeAplicada: 1, quantidadeDevolvida: 0, quantidadeInapta: 0, quantidadePendente: 0 }, total: 1, pagina: 1, limite: 20, limiteHistorico: 20 };
  const partsRequest = vi.fn<typeof fetch>(async () => Response.json(pecas));
  expect((await listarPecas(filial, osId, new URLSearchParams("pagina=1"), partsRequest)).itens[0].produtoNome).toBe("Tela");
  expect(String(partsRequest.mock.calls[0][0])).toContain(`/ordens-servico/${osId}/pecas?filialId=${filial}&pagina=1`);
  expect(partsRequest.mock.calls[0][1]).toMatchObject({ cache: "no-store", credentials: "same-origin" });
  expect((await listarPecasDocumento(filial, osId, partsRequest)).parcial).toBe(false);
  expect(String(partsRequest.mock.calls[1][0])).toContain("pagina=1&limite=100&limiteHistorico=100");
  await expect(listarPecas(filial, osId, new URLSearchParams(), vi.fn(async () => Response.json({ itens: [{ id: "fake" }] })))).rejects.toMatchObject({ kind: "unexpected" });
  const pagamentos = { pagamentos: [{ meio: "PIX", valor: "10.00", ocorridoEm: now }], valorTotal: "20.00", totalPago: "10.00", saldoRestante: "10.00" };
  const payRequest = vi.fn<typeof fetch>(async () => Response.json(pagamentos));
  expect((await consultarPagamentos(filial, osId, payRequest)).totalPago).toBe("10.00");
  expect(String(payRequest.mock.calls[0][0])).toContain(`/ordens-servico/${osId}/pagamentos?filialId=${filial}`);
  expect(payRequest.mock.calls[0][1]).toMatchObject({ cache: "no-store", credentials: "same-origin" });
  await expect(consultarPagamentos(filial, osId, vi.fn(async () => Response.json({ pagamentos: [{ meio: "PIX" }] })))).rejects.toMatchObject({ kind: "unexpected" });
});
test("pagina todas as peças e sinaliza o teto de segurança", async () => {
  const now = "2026-11-16T12:00:00.000Z";
  const resumo = { quantidadeUtilizada: 0, quantidadeEstornada: 0, quantidadeAplicada: 0, quantidadeDevolvida: 0, quantidadeInapta: 0, quantidadePendente: 0 };
  const page = (count: number, total: number, pagina: number) => ({ itens: Array.from({ length: count }, (_, index) => ({ usoId: `dddddddd-dddd-4ddd-8ddd-${String((pagina - 1) * 100 + index).padStart(12, "0")}`, numeroVersao: 1, ocorridoEm: now, produtoNome: "Tela", localDescricao: "Prateleira", quantidadeAplicada: 1, quantidadeEstornada: 0, quantidadeDevolvida: 0, quantidadeInapta: 0, quantidadePendente: 0 })), resumo, total, pagina, limite: 100, limiteHistorico: 100 });
  let calls = 0;
  const request = vi.fn<typeof fetch>(async () => { calls += 1; return Response.json(calls === 1 ? page(100, 150, 1) : page(50, 150, 2)); });
  const result = await listarPecasDocumento(filial, osId, request);
  expect(result.itens).toHaveLength(150);
  expect(result.parcial).toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
  expect(String(request.mock.calls[0][0])).toContain("pagina=1&limite=100&limiteHistorico=100");
  expect(String(request.mock.calls[1][0])).toContain("pagina=2&limite=100&limiteHistorico=100");
  const capped = vi.fn<typeof fetch>(async () => Response.json(page(100, 1001, 1)));
  const cappedResult = await listarPecasDocumento(filial, osId, capped);
  expect(capped).toHaveBeenCalledTimes(10);
  expect(cappedResult.itens).toHaveLength(1000);
  expect(cappedResult.parcial).toBe(true);
});
test("mensagem de documento não vaza detalhes internos", () => {
  expect(mensagemDocumento(new OsRequestError("unauthenticated"))).toMatch(/sessão expirou/);
  expect(mensagemDocumento(new OsRequestError("unavailable"))).toMatch(/indisponível no momento/);
  for (const kind of ["invalid", "forbidden", "not-found", "conflict", "unexpected"] as const) {
    expect(mensagemDocumento(new OsRequestError(kind))).toBe("Documento indisponível.");
  }
});
