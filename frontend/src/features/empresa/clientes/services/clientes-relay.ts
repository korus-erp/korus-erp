import { readSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie";
import { resolveBackendBaseUrl } from "../../../session/services/session-service";
import {
  hasOnlySingleParams,
  isUuid,
  validPaginationParams,
} from "../../services/empresa-get-relay";
import { readJsonBody } from "../../services/request-body";
import { pareceDadoCadastral } from "../model/cliente";

export type ParametrosClientes = { empresaId: string; filialId?: string; recurso?: string[] };

const headers = { "Cache-Control": "no-store" };
const limiteMs = 5_000;
const erros = {
  400: ["VALIDATION", "Dados da requisição inválidos."],
  401: ["AUTHENTICATION", "Autenticação necessária ou inválida."],
  403: ["AUTHORIZATION", "Operação não permitida."],
  404: ["NOT_FOUND", "Cliente não encontrado."],
  409: ["CONFLICT", "A operação conflita com o estado atual do recurso."],
  429: ["VALIDATION", "Aguarde antes de tentar novamente."],
  500: ["INTERNAL", "Não foi possível concluir a operação."],
  503: ["INTERNAL", "Não foi possível concluir a operação."],
} as const;

function falha(statusCode: keyof typeof erros) {
  const [code, message] = erros[statusCode];
  return Response.json(
    { statusCode, code, message, requestId: crypto.randomUUID() },
    { status: statusCode, headers },
  );
}

function envelopePublico(
  input: unknown,
  status: number,
): input is {
  statusCode: number;
  code: string;
  message: string;
  requestId: string;
} {
  if (!input || typeof input !== "object") return false;
  const { statusCode, code, message, requestId } = input as Record<string, unknown>;
  return (
    statusCode === status &&
    typeof code === "string" &&
    /^[A-Z_]{1,40}$/.test(code) &&
    typeof message === "string" &&
    message.length <= 160 &&
    typeof requestId === "string" &&
    /^[a-zA-Z0-9-]{1,100}$/.test(requestId)
  );
}

export async function relayClientes(
  request: Request,
  backendUrl: string | undefined,
  { empresaId, filialId, recurso = [] }: ParametrosClientes,
  send = fetch,
) {
  if (!isUuid(empresaId) || (filialId !== undefined && !isUuid(filialId))) return falha(400);
  const { method } = request;
  const [segmento] = recurso;
  if (recurso.length > 1) return falha(404);
  const permitido =
    method === "GET"
      ? !segmento || isUuid(segmento)
      : method === "POST"
        ? segmento === "busca" || (!!filialId && (!segmento || segmento === "selecao"))
        : method === "PATCH" && !!filialId && isUuid(segmento);
  if (!permitido) return falha(404);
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
  if (method !== "GET" && request.headers.get("origin") !== source.origin) return falha(403);
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return falha(401);
  const requestHeaders = new Headers({ Cookie: `${SESSION_COOKIE}=${token}` });
  let body: string | undefined;
  if (method !== "GET") {
    if (
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    )
      return falha(400);
    const payload = await readJsonBody(request, limiteMs, 8192);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return falha(400);
    body = JSON.stringify(payload);
    requestHeaders.set("Content-Type", "application/json");
    requestHeaders.set("Origin", source.origin);
  }
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return falha(503);
  const filial = filialId ? `/filiais/${filialId}` : "";
  const caminho = `/empresas/${empresaId}${filial}/clientes${segmento ? `/${segmento}` : ""}`;
  const destino = new URL(caminho, base);
  destino.search = params.toString();
  try {
    const response = await send(destino, {
      method,
      headers: requestHeaders,
      body,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(limiteMs),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (response.ok && payload !== null)
      return Response.json(payload, { status: response.status, headers });
    if (Object.hasOwn(erros, response.status)) {
      if (envelopePublico(payload, response.status)) {
        const { statusCode, code, message, requestId } = payload;
        return Response.json(
          { statusCode, code, message, requestId },
          { status: response.status, headers },
        );
      }
      return falha(response.status as keyof typeof erros);
    }
    return falha(503);
  } catch {
    return falha(503);
  }
}
