import { isDashboardData, type DashboardData } from '../model/dashboard-data.ts';

export async function consultarDashboard(
  empresaId: string,
  filialId: string | null,
  dias: 7 | 30,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<DashboardData> {
  const response = await request(
    filialId
      ? `/api/empresa/empresas/${encodeURIComponent(empresaId)}/filiais/${encodeURIComponent(filialId)}/dashboard?dias=${dias}`
      : `/api/empresa/empresas/${encodeURIComponent(empresaId)}/dashboard?dias=${dias}`,
    { cache: 'no-store', signal },
  );
  if (!response.ok) throw new Error('Não foi possível consultar o dashboard.');
  const data: unknown = await response.json();
  if (!isDashboardData(data) || data.periodoDias !== dias) {
    throw new Error('A resposta do dashboard é inválida.');
  }
  return data;
}
