import {
  hasOnlySingleParams,
  isUuid,
  validPaginationParams,
} from "../../services/empresa-get-relay";
import { falha, relayEmpresaJson } from "../../services/empresa-json-relay";

export type ParametrosOrcamentos = {
  empresaId: string;
  filialId: string;
  recurso?: string[];
};

export function relayOrcamentos(
  request: Request,
  backendUrl: string | undefined,
  { empresaId, filialId, recurso = [] }: ParametrosOrcamentos,
  send = fetch,
) {
  if (!isUuid(empresaId) || !isUuid(filialId)) return falha(400);
  const { method } = request;
  const [segmento] = recurso;
  const emitir = method === "POST" && recurso.length === 2 && isUuid(segmento) && recurso[1] === "emitir";
  const permitido =
    method === "GET"
      ? !segmento || isUuid(segmento)
      : method === "POST"
        ? !segmento || segmento === "produtos"
        : method === "PATCH" && isUuid(segmento);
  if (!emitir && (!permitido || recurso.length > 1)) return falha(404);
  const params = new URL(request.url).searchParams;
  if (method === "GET" && !segmento) {
    if (
      !hasOnlySingleParams(params, ["pagina", "limite"]) ||
      !validPaginationParams(params)
    )
      return falha(400);
  } else if (params.size) return falha(400);
  const caminho = `/empresas/${empresaId}/filiais/${filialId}/orcamentos${segmento ? `/${segmento}` : ""}${emitir ? "/emitir" : ""}`;
  return relayEmpresaJson(request, backendUrl, caminho, send);
}
