import assert from "node:assert/strict";
import test from "node:test";
import { isDashboardData, formatarDia } from "../model/dashboard-data.ts";
import { consultarDashboard } from "../services/dashboard-service.ts";

const dia = { dia: "2026-11-09", produtos: 2, entradas: 1, saidas: 0, ajustes: 0 };
const data = { periodoDias: 7, produtosAtivos: 12, produtosCriados: 2, movimentos: 1, filiaisAtivas: 2,
  unidadesDisponiveisLoja: 20, serie: Array.from({ length: 7 }, () => dia),
  recentes: [{ id: "mov-1", produto: "Aparelho", filial: "Centro", tipo: "ENTRADA", sentido: "AUMENTO",
    quantidade: 1, ocorridoEm: "2026-11-09T12:00:00.000Z" }] };

test("valida séries e contagens sem aceitar dados incompletos", () => {
  assert.equal(isDashboardData(data), true);
  assert.equal(isDashboardData({ ...data, serie: [dia] }), false);
  assert.equal(isDashboardData({ ...data, movimentos: -1 }), false);
  assert.equal(isDashboardData({ ...data, filiaisAtivas: -1 }), false);
  assert.equal(isDashboardData({ ...data, recentes: [{ ...data.recentes[0], ocorridoEm: "inválido" }] }), false);
  assert.equal(formatarDia("2026-11-09"), "09/11/2026");
});

test("consulta a filial solicitada e rejeita resposta de outro período", async () => {
  const requests: string[] = [];
  const fetcher = async (input: RequestInfo | URL) => { requests.push(String(input)); return Response.json(data); };
  const filial = "22222222-2222-4222-8222-222222222222";
  await consultarDashboard("11111111-1111-4111-8111-111111111111", filial, 7,
    new AbortController().signal, fetcher as typeof fetch);
  assert.match(requests[0], new RegExp(`/filiais/${filial}/dashboard\\?dias=7$`));
  await assert.rejects(() => consultarDashboard("empresa", filial, 30,
    new AbortController().signal, fetcher as typeof fetch));
  await consultarDashboard("11111111-1111-4111-8111-111111111111", null, 7,
    new AbortController().signal, fetcher as typeof fetch);
  assert.match(requests[2], /\/empresas\/11111111-1111-4111-8111-111111111111\/dashboard\?dias=7$/);
});
