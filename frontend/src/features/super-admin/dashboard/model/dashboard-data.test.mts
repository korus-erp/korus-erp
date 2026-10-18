import assert from "node:assert/strict";
import test from "node:test";
import { dashboardMetrics, exigirIndicadores, isDashboardEmpty } from "./dashboard-data.ts";
import { fetchDashboard } from "../services/api-dashboard-service.ts";

const token = "a".repeat(43);

const zeroed = {
  empresasCadastradas: 0,
  empresasAtivas: 0,
  empresasBloqueadas: 0,
  usuariosHabilitados: 0,
  filiaisAtivas: 0,
  convitesPendentes: 0,
};

test("projeta apenas as seis contagens administrativas recebidas da API", () => {
  const metrics = dashboardMetrics({
    empresasCadastradas: 9,
    empresasAtivas: 7,
    empresasBloqueadas: 2,
    usuariosHabilitados: 23,
    filiaisAtivas: 12,
    convitesPendentes: 3,
  });
  assert.deepEqual(metrics.map(({ value }) => value), [9, 7, 2, 23, 12, 3]);
  assert.equal(metrics.some(({ label }) => /vendas|estoque/i.test(label)), false);
});

test("preserva indisponibilidade sem fabricar contagem de convites", () => {
  const metrics = dashboardMetrics({
    empresasCadastradas: 0,
    empresasAtivas: 0,
    empresasBloqueadas: 0,
    usuariosHabilitados: 0,
    filiaisAtivas: 0,
    convitesPendentes: null,
  });
  assert.equal(metrics.at(-1)?.value, null);
});

test("vazio exige todas as contagens zeradas e não trata ausência de fonte como zero", () => {
  assert.equal(isDashboardEmpty(zeroed), true);
  assert.equal(isDashboardEmpty({ ...zeroed, convitesPendentes: null }), false);
  assert.equal(isDashboardEmpty({ ...zeroed, empresasCadastradas: 1 }), false);
});

test("exigirIndicadores devolve o dado real quando a fonte responde", () => {
  const data = { ...zeroed, empresasCadastradas: 5 };
  assert.equal(exigirIndicadores(data), data);
});

test("exigirIndicadores falha quando não há indicadores disponíveis", () => {
  assert.throws(
    () => exigirIndicadores(null),
    /^Error: Não foi possível consultar os indicadores administrativos\.$/,
  );
});

test("busca o dashboard com cookie de sessão e sem cache", async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const request = async (input: URL | RequestInfo, init?: RequestInit) => {
    seen = { url: String(input), init: init ?? {} };
    return Response.json({
      empresasCadastradas: 3, empresasAtivas: 2, empresasBloqueadas: 1,
      usuariosHabilitados: 4, filiaisAtivas: 5, convitesPendentes: 2,
    });
  };
  const data = await fetchDashboard(token, "http://127.0.0.1:3333", request as typeof fetch);
  assert.equal(data?.empresasCadastradas, 3);
  assert.equal(seen?.url, "http://127.0.0.1:3333/super-admin/dashboard");
  assert.equal((seen?.init.headers as Record<string, string>).Cookie, `korus_session=${token}`);
  assert.equal(seen?.init.cache, "no-store");
});

test("não inventa indicadores quando a API falha ou retorna contrato inválido", async () => {
  const failed = async () => new Response(null, { status: 503 });
  const malformed = async () => Response.json({ filiaisAtivas: ["filial"] });
  assert.equal(await fetchDashboard(token, "http://127.0.0.1:3333", failed as typeof fetch), null);
  assert.equal(await fetchDashboard(token, "http://127.0.0.1:3333", malformed as typeof fetch), null);
  assert.equal(await fetchDashboard(undefined, "http://127.0.0.1:3333", failed as typeof fetch), null);
});
