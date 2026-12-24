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
  const acao =
    isUuid(segmento) &&
    ((method === "POST" &&
      recurso.length === 2 &&
      ["emitir", "revisar", "descartar", "cancelar"].includes(recurso[1])) ||
      (method === "GET" && recurso.length === 2 && recurso[1] === "revisao") ||
      (method === "GET" &&
        recurso.length === 3 &&
        recurso[1] === "versoes" &&
        /^[1-9]\d{0,9}$/.test(recurso[2])));
  const permitido =
    method === "GET"
      ? !segmento || isUuid(segmento)
      : method === "POST"
        ? !segmento || segmento === "produtos"
        : method === "PATCH" && isUuid(segmento);
  if (!acao && (!permitido || recurso.length > 1)) return falha(404);
  const params = new URL(request.url).searchParams;
  if (method === "GET" && !segmento) {
    if (
      !hasOnlySingleParams(params, ["pagina", "limite"]) ||
      !validPaginationParams(params)
    )
      return falha(400);
  } else if (params.size) return falha(400);
  const caminho = `/empresas/${empresaId}/filiais/${filialId}/orcamentos${segmento ? `/${recurso.join("/")}` : ""}`;
  return relayEmpresaJson(request, backendUrl, caminho, send);
}
