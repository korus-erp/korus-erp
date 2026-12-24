import {
  hasOnlySingleParams,
  isUuid,
  validPaginationParams,
} from "../../services/empresa-get-relay";
import { falha, relayEmpresaJson } from "../../services/empresa-json-relay";
import { pareceDadoCadastral } from "../model/cliente";

export type ParametrosClientes = { empresaId: string; filialId?: string; recurso?: string[] };

export async function relayClientes(
  request: Request,
  backendUrl: string | undefined,
  { empresaId, filialId, recurso = [] }: ParametrosClientes,
  send = fetch,
) {
  if (!isUuid(empresaId) || (filialId !== undefined && !isUuid(filialId))) return falha(400);
  const { method } = request;
  const [segmento] = recurso;
  const ausente = "Cliente não encontrado.";
  if (recurso.length > 1) return falha(404, ausente);
  const permitido =
    method === "GET"
      ? !segmento || isUuid(segmento)
      : method === "POST"
        ? segmento === "busca" || (!!filialId && (!segmento || segmento === "selecao"))
        : method === "PATCH" && !!filialId && isUuid(segmento);
  if (!permitido) return falha(404, ausente);
  const source = new URL(request.url);
  const params = source.searchParams;
  if (method !== "GET" || segmento) {
    if (params.size) return falha(400);
  } else if (
    !hasOnlySingleParams(params, ["busca", "pagina", "limite"]) ||
    !validPaginationParams(params) ||
    (params.has("busca") && pareceDadoCadastral(params.get("busca") ?? ""))
  )
    return falha(400);
  const filial = filialId ? `/filiais/${filialId}` : "";
  const caminho = `/empresas/${empresaId}${filial}/clientes${segmento ? `/${segmento}` : ""}`;
  return relayEmpresaJson(request, backendUrl, caminho, send, 8192, ausente);
}
