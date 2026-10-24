import {
  hasOnlySingleParams,
  isUuid,
  relayEmpresaGet,
} from "../../services/empresa-get-relay.ts";

export function relayFiliaisAtivas(
  request: Request,
  backendUrl: string | undefined,
  empresaId: string,
  backendRequest: typeof fetch = fetch,
): Promise<Response> {
  if (!isUuid(empresaId)) {
    return Promise.resolve(Response.json(
      { code: "INVALID_REQUEST" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    ));
  }
  return relayEmpresaGet(
    request,
    backendUrl,
    `/empresas/${empresaId}/filiais`,
    (params) => hasOnlySingleParams(params, []) && Array.from(params).length === 0,
    backendRequest,
  );
}

export function relayValidacaoFilial(
  request: Request,
  backendUrl: string | undefined,
  empresaId: string,
  filialId: string,
  backendRequest: typeof fetch = fetch,
): Promise<Response> {
  if (!isUuid(empresaId) || !isUuid(filialId)) {
    return Promise.resolve(Response.json(
      { code: "INVALID_REQUEST" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    ));
  }
  return relayEmpresaGet(
    request,
    backendUrl,
    `/empresas/${empresaId}/filiais/${filialId}/contexto`,
    (params) => hasOnlySingleParams(params, []) && Array.from(params).length === 0,
    backendRequest,
  );
}
