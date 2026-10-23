import { readSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie.ts";
import { resolveBackendBaseUrl } from "../../../session/services/session-service.ts";
import { isEmpresaListItem } from "../model/empresa-list-item.ts";
import { isEmpresaCriada, normalizeCadastro, normalizeCompany } from "../model/empresa-cadastro.ts";

// Nine free-text fields, including address/contact, fit comfortably in 64 KiB.
// The cap bounds memory for a request body the backend does not size-limit.
export const EMPRESA_BODY_LIMIT_BYTES = 65_536;
export const EMPRESA_RELAY_TIMEOUT_MS = 5_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(status: number, code: string): Response {
  return Response.json({ code }, { status, headers: { "Cache-Control": "no-store" } });
}

async function readBody(request: Request, timeoutMs: number): Promise<unknown | null> {
  if (!request.body) return null;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try { reader = request.body.getReader(); } catch { return null; }
  let completed = false;
  let size = 0;
  let emptyChunks = 0;
  const chunks: Uint8Array[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
  try {
    for (;;) {
      const next = await Promise.race([reader.read(), timeout]);
      if (next === null) return null;
      if (next.done) { completed = true; break; }
      if (!next.value.byteLength) {
        if (++emptyChunks > 16) return null;
        continue;
      }
      emptyChunks = 0;
      size += next.value.byteLength;
      if (size > EMPRESA_BODY_LIMIT_BYTES) return null;
      chunks.push(next.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch { return null; }
  finally {
    if (timer) clearTimeout(timer);
    if (completed) reader.releaseLock();
    else void reader.cancel().catch(() => {});
  }
}

async function relay(
  request: Request,
  method: "POST" | "GET" | "PATCH",
  id: string | undefined,
  backendUrl: string | undefined,
  backendRequest: typeof fetch,
  timeoutMs: number,
): Promise<Response> {
  if (request.method !== method) return fail(405, "METHOD_NOT_ALLOWED");
  const url = new URL(request.url);
  if (url.search || (id !== undefined && !UUID.test(id))) return fail(400, "INVALID_REQUEST");
  const mutation = method !== "GET";
  const origin = request.headers.get("origin");
  if (mutation && (!origin || origin !== url.origin)) return fail(403, "ORIGIN_NOT_ALLOWED");
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401, "SESSION_INVALID");
  let body: unknown;
  if (mutation) {
    if (request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json")
      return fail(400, "INVALID_REQUEST");
    const input = await readBody(request, timeoutMs);
    body = method === "POST" ? normalizeCadastro(input) : normalizeCompany(input, true);
    if (!body) return fail(400, "INVALID_REQUEST");
  }
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503, "SERVICE_UNAVAILABLE");
  const destination = new URL(id ? `/super-admin/empresas/${id}` : "/super-admin/empresas", base);
  let response: Response;
  try {
    response = await backendRequest(destination, {
      method,
      headers: {
        Cookie: `${SESSION_COOKIE}=${token}`,
        ...(mutation ? { Origin: origin!, "Content-Type": "application/json" } : {}),
      },
      ...(mutation ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch { return fail(503, "SERVICE_UNAVAILABLE"); }
  if (response.status === 400) return fail(400, "INVALID_REQUEST");
  if (response.status === 401) return fail(401, "SESSION_INVALID");
  if (response.status === 403) return fail(403, "ACCESS_DENIED");
  if (response.status === 404) return fail(404, "EMPRESA_NOT_FOUND");
  if (response.status === 409) return fail(409, method === "POST" ? "CADASTRO_CONFLICT" : "CNPJ_CONFLICT");
  const expected = method === "POST" ? 201 : 200;
  if (response.status !== expected) return fail(503, "SERVICE_UNAVAILABLE");
  try {
    const data: unknown = await response.json();
    if (!isEmpresaListItem(data) || (id && data.id !== id) || (method === "POST" && !isEmpresaCriada(data)))
      return fail(503, "SERVICE_UNAVAILABLE");
    return Response.json({
      id: data.id, razaoSocial: data.razaoSocial, nomeFantasia: data.nomeFantasia,
      cnpj: data.cnpj, status: data.status, createdAt: data.createdAt, updatedAt: data.updatedAt,
      ...(method === "POST" && isEmpresaCriada(data) ? { administrador: {
        id: data.administrador.id, empresaId: data.administrador.empresaId, estado: data.administrador.estado,
      } } : {}),
    }, { status: expected, headers: { "Cache-Control": "no-store" } });
  } catch { return fail(503, "SERVICE_UNAVAILABLE"); }
}

export function relayCreateEmpresa(request: Request, backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch, timeoutMs = EMPRESA_RELAY_TIMEOUT_MS) {
  return relay(request, "POST", undefined, backendUrl, backendRequest, timeoutMs);
}
export function relayGetEmpresa(request: Request, id: string, backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch, timeoutMs = EMPRESA_RELAY_TIMEOUT_MS) {
  return relay(request, "GET", id, backendUrl, backendRequest, timeoutMs);
}
export function relayEditEmpresa(request: Request, id: string, backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch, timeoutMs = EMPRESA_RELAY_TIMEOUT_MS) {
  return relay(request, "PATCH", id, backendUrl, backendRequest, timeoutMs);
}
