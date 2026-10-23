import { readSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie.ts";
import { resolveBackendBaseUrl } from "../../../session/services/session-service.ts";
import { isEmpresaListItem } from "../model/empresa-list-item.ts";
import { normalizeStatusJustification, type EmpresaStatusAction } from "../model/status-change.ts";

export const EMPRESA_STATUS_TIMEOUT_MS = 5_000;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_EMPTY_BODY_CHUNKS = 16;
export const MAX_STATUS_BODY_BYTES = 8_192;

function errorResponse(status: number, code: string): Response {
  return Response.json({ code }, { status, headers: { "Cache-Control": "no-store" } });
}

async function readJustification(request: Request, timeoutMs: number): Promise<string | null> {
  if (!request.body) return null;

  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try {
    reader = request.body.getReader();
  } catch {
    return null;
  }
  let completed = false;
  let emptyChunks = 0;
  let size = 0;
  const chunks: Uint8Array[] = [];
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timeoutId = setTimeout(() => resolve(null), timeoutMs);
  });

  try {
    for (;;) {
      const next = await Promise.race([reader.read(), timeout]);
      if (next === null) return null;
      if (next.done) {
        completed = true;
        break;
      }
      if (next.value.byteLength === 0) {
        emptyChunks += 1;
        if (emptyChunks > MAX_EMPTY_BODY_CHUNKS) return null;
        continue;
      }
      emptyChunks = 0;
      size += next.value.byteLength;
      if (size > MAX_STATUS_BODY_BYTES) return null;
      chunks.push(next.value);
    }
    const body = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      Object.keys(parsed).length !== 1 || !Object.hasOwn(parsed, "justificativa")) return null;
    return normalizeStatusJustification((parsed as Record<string, unknown>).justificativa);
  } catch {
    return null;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    if (completed) reader.releaseLock();
    else void reader.cancel().catch(() => {});
  }
}

export async function relayEmpresaStatus(
  request: Request,
  id: string,
  action: EmpresaStatusAction,
  backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch,
  timeoutMs = EMPRESA_STATUS_TIMEOUT_MS,
): Promise<Response> {
  if (request.method !== "POST") return errorResponse(405, "METHOD_NOT_ALLOWED");
  const url = new URL(request.url);
  if (!UUID_PATTERN.test(id) || url.search) {
    return errorResponse(400, "INVALID_REQUEST");
  }
  const origin = request.headers.get("origin");
  if (!origin || origin !== url.origin) return errorResponse(403, "ORIGIN_NOT_ALLOWED");

  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return errorResponse(401, "SESSION_INVALID");
  const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") return errorResponse(400, "INVALID_REQUEST");
  const justificativa = await readJustification(request, timeoutMs);
  if (!justificativa) return errorResponse(400, "INVALID_REQUEST");
  const baseUrl = resolveBackendBaseUrl(backendUrl);
  if (!baseUrl) return errorResponse(503, "SERVICE_UNAVAILABLE");

  let response: Response;
  try {
    response = await backendRequest(new URL(`/super-admin/empresas/${id}/${action}`, baseUrl), {
      method: "POST",
      headers: {
        Cookie: `${SESSION_COOKIE}=${token}`,
        Origin: origin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ justificativa }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return errorResponse(503, "SERVICE_UNAVAILABLE");
  }

  if (response.status === 400) return errorResponse(400, "INVALID_REQUEST");
  if (response.status === 401) return errorResponse(401, "SESSION_INVALID");
  if (response.status === 403) return errorResponse(403, "ACCESS_DENIED");
  if (response.status === 404) return errorResponse(404, "EMPRESA_NOT_FOUND");
  if (response.status === 409) return errorResponse(409, "STATUS_CONFLICT");
  if (response.status !== 201) return errorResponse(503, "SERVICE_UNAVAILABLE");

  try {
    const data: unknown = await response.json();
    if (!isEmpresaListItem(data) || data.id !== id ||
      data.status !== (action === "bloquear" ? "BLOQUEADA" : "ATIVA")) {
      return errorResponse(503, "SERVICE_UNAVAILABLE");
    }
    return Response.json({
      id: data.id,
      razaoSocial: data.razaoSocial,
      nomeFantasia: data.nomeFantasia,
      cnpj: data.cnpj,
      status: data.status,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch {
    return errorResponse(503, "SERVICE_UNAVAILABLE");
  }
}
