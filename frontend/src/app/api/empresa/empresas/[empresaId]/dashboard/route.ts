import { relayEmpresaDashboardConsolidado } from '@/features/empresa/dashboard/services/dashboard-relay';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ empresaId: string }> },
) {
  const { empresaId } = await params;
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === 'production' ? undefined : 'http://127.0.0.1:3333');
  return relayEmpresaDashboardConsolidado(request, backendUrl, empresaId);
}
