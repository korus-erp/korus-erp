import { expect, test, vi } from "vitest";
import { abrirOs, consultarOs, listarOs, OsRequestError, publicarProposta } from "./os-http";
const filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", osId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
test("consulta listagem com filtros, paginação e contexto consolidado", async () => {
  for (const context of [filial, null]) {
    const request = vi.fn<typeof fetch>(async () => Response.json({ itens: [], total: 0, pagina: 2, limite: 20 }));
    expect((await listarOs(context, new URLSearchParams("pagina=2&situacao=RECEBIDA&busca=Ana"), request)).pagina).toBe(2);
    expect(String(request.mock.calls[0][0])).toContain("pagina=2&situacao=RECEBIDA&busca=Ana");
    expect(String(request.mock.calls[0][0]).includes("filialId=")).toBe(context !== null);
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
  await publicarProposta(filial, osId, { chaveIdempotencia: osId, tipo: "PRECO_ACORDADO", diagnostico: "Tela", valorTotal: "299.90" }, request);
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).not.toHaveProperty("itens");
});
test("aceita abertura repetida e detalhe com recibo e propostas persistidos", async () => {
  const created = "2026-11-12T12:00:00.000Z";
  const receipt = { versao: 1, geradoEm: created, conteudo: { situacao: "RECEBIDA" } };
  const os = { id: osId, empresaId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", filialId: filial, situacao: "RECEBIDA", motivoEncerramento: null, cliente: { cpf: "52998224725", nome: "Ana", telefone: "11988887777" }, aparelho: { marca: "Samsung", modelo: null, cor: null, identificadores: [] }, defeitoRelatado: "Tela quebrada", checklistEstruturaVersao: 1, checklist: [{ item: "Tela", condicao: "Trincada", observacao: null }], custodia: [{ tipo: "RECEBIMENTO_FILIAL", observacao: null, ocorridoEm: created }], recibo: receipt, criadaEm: created, atualizadaEm: created };
  const input = { chaveIdempotencia: osId, cliente: { cpf: os.cliente.cpf, nome: os.cliente.nome, telefone: os.cliente.telefone }, aparelho: os.aparelho, defeitoRelatado: os.defeitoRelatado, checklist: os.checklist };
  const opening = vi.fn<typeof fetch>(async () => Response.json({ ordemServico: os, repetido: true }, { status: 201 }));
  expect((await abrirOs(filial, input, opening)).repetido).toBe(true);
  expect(JSON.parse(String(opening.mock.calls[0][1]?.body)).chaveIdempotencia).toBe(osId);
  const detail = vi.fn<typeof fetch>(async () => Response.json({ ...os, propostas: [], propostaVigente: null, recibos: [receipt] }));
  const result = await consultarOs(filial, osId, detail);
  expect(result.recibos[0].conteudo).toEqual(receipt.conteudo);
});
