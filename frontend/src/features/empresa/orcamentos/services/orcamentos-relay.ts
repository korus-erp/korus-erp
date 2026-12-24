import {
  hasOnlySingleParams,
  isUuid,
  validPaginationParams,
} from "../../services/empresa-get-relay";
import { falha, relayEmpresaJson, relayEmpresaPdf } from "../../services/empresa-json-relay";

export type ParametrosOrcamentos = {
  empresaId: string;
  filialId?: string;
  recurso?: string[];
};

export function relayOrcamentos(
  request: Request,
  backendUrl: string | undefined,
  { empresaId, filialId, recurso = [] }: ParametrosOrcamentos,
  send = fetch,
) {
  if (!isUuid(empresaId) || (filialId !== undefined && !isUuid(filialId)))
    return falha(400);
  const { method } = request;
  const [segmento] = recurso;
  if (
    !filialId &&
    !(
      (method === "GET" && recurso[1] !== "revisao") ||
      (method === "POST" && segmento === "pesquisar" && recurso.length === 1)
    )
  )
    return falha(404);
  const pdf = recurso.length === 4 && recurso[3] === "pdf";
  const acao =
    isUuid(segmento) &&
    ((method === "POST" &&
      recurso.length === 2 &&
      ["emitir", "revisar", "descartar", "cancelar", "conferir", "converter"].includes(recurso[1])) ||
      (method === "GET" && recurso.length === 2 && recurso[1] === "revisao") ||
      (method === "GET" &&
        (recurso.length === 3 || pdf) &&
        recurso[1] === "versoes" &&
        /^[1-9]\d{0,9}$/.test(recurso[2])));
  const permitido =
    method === "GET"
      ? !segmento || isUuid(segmento)
      : method === "POST"
        ? !segmento || segmento === "produtos" || segmento === "pesquisar"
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
  const escopo = filialId ? `/filiais/${filialId}` : "";
  const caminho = `/empresas/${empresaId}${escopo}/orcamentos${segmento ? `/${recurso.join("/")}` : ""}`;
  if (pdf) return relayEmpresaPdf(request, backendUrl, caminho, send);
  return relayEmpresaJson(request, backendUrl, caminho, send);
}
