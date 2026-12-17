import { expect, test, vi } from "vitest";
import { executarComando, listarCaixasAbertos } from "./operacao-http";
import type { ComandoOs } from "../model/operacao";

const filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const osId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
test("pagamento envia a versão, caixa e chave exatos sem calcular saldo no cliente", async () => {
  const input = { chaveIdempotencia: osId, numeroVersao: 2, caixaId: filial, meio: "PIX" as const, valor: "30.00" };
  const request = vi.fn<typeof fetch>(async () => Response.json({ pagamento: { id: osId, osId, caixaId: filial, valor: "30.00", meio: "PIX", numeroVersao: 2 }, valorTotal: "100.00", totalPago: "30.00", saldoRestante: "70.00", repetido: true }, { status: 201 }));
  await executarComando(filial, osId, { tipo: "pagamentos", input }, request);
  expect(String(request.mock.calls[0][0])).toBe(`/api/empresa/ordens-servico/${osId}/pagamentos?filialId=${filial}`);
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual(input);
  expect(request.mock.calls[0][1]).toMatchObject({ method: "POST", credentials: "same-origin", cache: "no-store" });
  await expect(executarComando(filial, osId, { tipo: "pagamentos", input }, vi.fn(async () => Response.json({ ok: true })))).rejects.toMatchObject({ kind: "unexpected" });
});
test("lista somente caixas abertos reais e rejeita projeção inesperada", async () => {
  const caixa = { id: osId, estado: "ABERTO", abertaEm: "2026-11-17T12:00:00Z" };
  const request = vi.fn<typeof fetch>(async () => Response.json([caixa]));
  expect(await listarCaixasAbertos(filial, request)).toEqual([caixa]);
  expect(String(request.mock.calls[0][0])).toBe(`/api/empresa/caixas?filialId=${filial}&estado=ABERTO`);
  await expect(listarCaixasAbertos(filial, vi.fn(async () => Response.json([{ ...caixa, estado: "FECHADO" }])))).rejects.toMatchObject({ kind: "unexpected" });
});
test("conclusão e retirada aceitam os contratos reais de encerramento, inclusive replay", async () => {
  const concluir: ComandoOs = { tipo: "execucao/concluir", input: { chaveIdempotencia: osId, numeroVersao: 2, resultadoTecnico: "Tela substituída", condicaoFinal: "Funcionando", garantiaPrazoDias: 90 } };
  await executarComando(filial, osId, concluir, vi.fn(async () => Response.json({ ordemServicoSituacao: "PRONTA_PARA_RETIRADA", garantia: { propostaId: osId, termos: "90 dias", inicioEm: null }, repetido: false })));
  await executarComando(filial, osId, concluir, vi.fn(async () => Response.json({ ordemServicoSituacao: "ENCERRADA", garantia: { propostaId: osId, termos: "90 dias", inicioEm: "2026-11-17T12:00:00Z" }, repetido: true })));
  await executarComando(filial, osId, { tipo: "retirada", input: { chaveIdempotencia: osId, recebedorIdentificacao: "Ana" } }, vi.fn(async () => Response.json({ ordemServicoSituacao: "ENCERRADA", motivoEncerramento: "ORCAMENTO_RECUSADO", entregueEm: "2026-11-17T12:00:00Z", repetido: true })));
});
