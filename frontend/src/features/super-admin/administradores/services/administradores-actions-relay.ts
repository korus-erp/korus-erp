import { readSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie.ts";
import { resolveBackendBaseUrl } from "../../../session/services/session-service.ts";
import {
  isAlteracaoEstadoConta, isConviteAdministrativo, isUuid, normalizeAccountJustification,
  sameUuid, type ContaStatusAction,
} from "../model/administrador.ts";
import { ADMIN_RELAY_TIMEOUT_MS, readBoundedAdminBody } from "./administradores-relay.ts";

function fail(status: number, code: string): Response {
  return Response.json({ code }, { status, headers: { "Cache-Control": "no-store" } });
}

function classify(status: number): Response {
  if (status === 400) return fail(400, "INVALID_REQUEST");
  if (status === 401) return fail(401, "SESSION_INVALID");
  if (status === 403) return fail(403, "ACCESS_DENIED");
  if (status === 404) return fail(404, "ADMIN_NOT_FOUND");
  if (status === 409) return fail(409, "ACTION_CONFLICT");
  return fail(503, "SERVICE_UNAVAILABLE");
}

async function forward(
  request: Request, method: "GET" | "POST", backendPath: string, backendUrl: string | undefined,
  body: unknown, backendRequest: typeof fetch, timeoutMs: number,
): Promise<Response> {
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401, "SESSION_INVALID");
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503, "SERVICE_UNAVAILABLE");
  try {
    return await backendRequest(new URL(backendPath, base), {
      method,
      headers: { Cookie: `${SESSION_COOKIE}=${token}`,
        ...(method === "POST" ? { Origin: request.headers.get("origin")!, ...(body ? { "Content-Type": "application/json" } : {}) } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
    });
  } catch { return fail(503, "SERVICE_UNAVAILABLE"); }
}

function validRequest(request: Request, method: "GET" | "POST"): Response | null {
  if (request.method !== method) return fail(405, "METHOD_NOT_ALLOWED");
  const url = new URL(request.url);
  if (url.search) return fail(400, "INVALID_REQUEST");
  if (method === "POST" && request.headers.get("origin") !== url.origin)
    return fail(403, "ORIGIN_NOT_ALLOWED");
  return null;
}

export async function relayConviteStatus(
  request: Request, empresaId: string, usuarioId: string, backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch, timeoutMs = ADMIN_RELAY_TIMEOUT_MS,
): Promise<Response> {
  const invalid = validRequest(request, "GET");
  if (invalid) return invalid;
  if (!isUuid(empresaId) || !isUuid(usuarioId)) return fail(400, "INVALID_REQUEST");
  const response = await forward(request, "GET",
    `/super-admin/empresas/${empresaId}/administradores/${usuarioId}/convite`,
    backendUrl, undefined, backendRequest, timeoutMs);
  if (response.status !== 200) return classify(response.status);
  try {
    const data: unknown = await response.json();
    if (!isConviteAdministrativo(data)) return fail(503, "SERVICE_UNAVAILABLE");
    return Response.json({ estado: data.estado, podeSolicitar: data.podeSolicitar },
      { headers: { "Cache-Control": "no-store" } });
  } catch { return fail(503, "SERVICE_UNAVAILABLE"); }
}

async function hasEmptyBody(request: Request, timeoutMs: number): Promise<boolean> {
  if (request.headers.get("content-type") !== null) return false;
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null && contentLength.trim() !== "0") return false;
  if (!request.body) return true;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try { reader = request.body.getReader(); } catch { return false; }
  let completed = false;
  let emptyChunks = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
  try {
    for (;;) {
      const next = await Promise.race([reader.read(), timeout]);
      if (next === null) return false;
      if (next.done) { completed = true; return true; }
      if (!(next.value instanceof Uint8Array) || next.value.byteLength > 0 || ++emptyChunks > 16)
        return false;
    }
  } catch { return false; }
  finally {
    if (timer) clearTimeout(timer);
    if (completed) reader.releaseLock();
    else void reader.cancel().catch(() => {});
  }
}

export async function relaySolicitarConvite(
  request: Request, usuarioId: string, backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch, timeoutMs = ADMIN_RELAY_TIMEOUT_MS,
): Promise<Response> {
  const invalid = validRequest(request, "POST");
  if (invalid) return invalid;
  if (!isUuid(usuarioId)) return fail(400, "INVALID_REQUEST");
  if (!readSessionToken(request.headers.get("cookie"))) return fail(401, "SESSION_INVALID");
  if (!(await hasEmptyBody(request, timeoutMs)))
    return fail(400, "INVALID_REQUEST");
  const response = await forward(request, "POST", `/super-admin/administradores/${usuarioId}/convite`,
    backendUrl, undefined, backendRequest, timeoutMs);
  if (response.status !== 202) return classify(response.status);
  try {
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || (data as { estado?: unknown }).estado !== "SOLICITADO")
      return fail(503, "SERVICE_UNAVAILABLE");
    return Response.json({ estado: "SOLICITADO" }, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch { return fail(503, "SERVICE_UNAVAILABLE"); }
}

export async function relayContaStatus(
  request: Request, usuarioId: string, action: ContaStatusAction, backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch, timeoutMs = ADMIN_RELAY_TIMEOUT_MS,
): Promise<Response> {
  const invalid = validRequest(request, "POST");
  if (invalid) return invalid;
  if (!isUuid(usuarioId) || (action !== "bloquear" && action !== "desbloquear"))
    return fail(400, "INVALID_REQUEST");
  if (request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json")
    return fail(400, "INVALID_REQUEST");
  const data = await readBoundedAdminBody(request, timeoutMs);
  if (!data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).length !== 1 ||
    !Object.hasOwn(data, "justificativa")) return fail(400, "INVALID_REQUEST");
  const justificativa = normalizeAccountJustification((data as Record<string, unknown>).justificativa);
  if (!justificativa) return fail(400, "INVALID_REQUEST");
  const response = await forward(request, "POST", `/super-admin/usuarios/${usuarioId}/${action}`,
    backendUrl, { justificativa }, backendRequest, timeoutMs);
  if (response.status !== 201) return classify(response.status);
  try {
    const result: unknown = await response.json();
    if (!isAlteracaoEstadoConta(result) || !sameUuid(result.id, usuarioId) ||
      result.estado !== (action === "bloquear" ? "BLOQUEADA" : "ATIVA"))
      return fail(503, "SERVICE_UNAVAILABLE");
    return Response.json({ id: result.id, estado: result.estado, habilitada: result.habilitada },
      { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch { return fail(503, "SERVICE_UNAVAILABLE"); }
}
