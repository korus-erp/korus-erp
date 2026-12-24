import { readSessionToken, SESSION_COOKIE } from "../../session/services/session-cookie";
import { resolveBackendBaseUrl } from "../../session/services/session-service";
import { readJsonBody } from "./request-body";

const headers = { "Cache-Control": "no-store" };
const limiteMs = 5_000;
const erros = {
  400: ["VALIDATION", "Dados da requisição inválidos."],
  401: ["AUTHENTICATION", "Autenticação necessária ou inválida."],
  403: ["AUTHORIZATION", "Operação não permitida."],
  404: ["NOT_FOUND", "Registro não encontrado."],
  409: ["CONFLICT", "A operação conflita com o estado atual do recurso."],
  429: ["VALIDATION", "Aguarde antes de tentar novamente."],
  500: ["INTERNAL", "Não foi possível concluir a operação."],
  503: ["INTERNAL", "Não foi possível concluir a operação."],
} as const;

export function falha(statusCode: keyof typeof erros, ausente?: string) {
  const [code, padrao] = erros[statusCode];
  const message = statusCode === 404 && ausente ? ausente : padrao;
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

export function relayEmpresaPdf(
  request: Request, backendUrl: string | undefined, caminho: string, send: typeof fetch,
) {
  if (request.method !== "GET") return falha(404);
  return relayEmpresa(request, backendUrl, caminho, send, "pdf");
}

export function relayEmpresaJson(
  request: Request, backendUrl: string | undefined, caminho: string,
  send: typeof fetch, limiteBytes?: number, ausente?: string,
) {
  return relayEmpresa(request, backendUrl, caminho, send, "json", limiteBytes, ausente);
}

async function relayEmpresa(
  request: Request, backendUrl: string | undefined, caminho: string,
  send: typeof fetch, formato: "json" | "pdf", limiteBytes?: number, ausente?: string,
) {
  const source = new URL(request.url);
  const { method } = request;
  const params = source.searchParams;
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
    const payload = await readJsonBody(request, limiteMs, limiteBytes);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return falha(400);
    body = JSON.stringify(payload);
    requestHeaders.set("Content-Type", "application/json");
    requestHeaders.set("Origin", source.origin);
  }
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return falha(503);
  const destino = new URL(caminho, base);
  destino.search = params.toString();
  try {
    const response = await send(destino, {
      method,
      headers: requestHeaders,
      body,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(formato === "pdf" ? 25000 : limiteMs),
    });
    if (formato === "pdf" && response.ok) {
      const disposition = response.headers.get("content-disposition") ?? "";
      if (response.status !== 200 || response.headers.get("content-type") !== "application/pdf" ||
          !/^inline; filename="ORC-\d{6,}-v[1-9]\d*\.pdf"$/.test(disposition)) return falha(503);
      const bytes = await response.arrayBuffer();
      const decoder = new TextDecoder();
      if (decoder.decode(bytes.slice(0, 5)) !== "%PDF-" ||
          !decoder.decode(bytes.slice(-16)).trimEnd().endsWith("%%EOF")) return falha(503);
      return new Response(bytes, { headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": "application/pdf",
        "Content-Disposition": disposition,
        "X-Content-Type-Options": "nosniff",
      } });
    }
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
      return falha(response.status as keyof typeof erros, ausente);
    }
    return falha(503);
  } catch {
    return falha(503);
  }
}
