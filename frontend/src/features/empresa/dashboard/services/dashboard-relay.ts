import { hasOnlySingleParams, isUuid, relayEmpresaGet } from '../../services/empresa-get-relay.ts';

export function relayEmpresaDashboard(
  request: Request,
  backendUrl: string | undefined,
  empresaId: string,
  filialId: string,
  backendRequest: typeof fetch = fetch,
): Promise<Response> {
  if (!isUuid(empresaId) || !isUuid(filialId)) {
    return Promise.resolve(Response.json({ code: 'INVALID_REQUEST' }, { status: 400 }));
  }
  return relayEmpresaGet(
    request,
    backendUrl,
    `/empresas/${empresaId}/filiais/${filialId}/dashboard`,
    (params) => hasOnlySingleParams(params, ['dias']) &&
      (!params.has('dias') || ['7', '30'].includes(params.get('dias') ?? '')),
    backendRequest,
  );
}

export function relayEmpresaDashboardConsolidado(
  request: Request,
  backendUrl: string | undefined,
  empresaId: string,
  backendRequest: typeof fetch = fetch,
): Promise<Response> {
  if (!isUuid(empresaId)) {
    return Promise.resolve(Response.json({ code: 'INVALID_REQUEST' }, { status: 400 }));
  }
  return relayEmpresaGet(
    request,
    backendUrl,
    `/empresas/${empresaId}/dashboard`,
    (params) => hasOnlySingleParams(params, ['dias']) &&
      (!params.has('dias') || ['7', '30'].includes(params.get('dias') ?? '')),
    backendRequest,
  );
}
