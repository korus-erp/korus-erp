import { readSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie.ts";
import { resolveBackendBaseUrl } from "../../../session/services/session-service.ts";
import {
  isAdministrador, isAdministradorCriado, isAdministradoresPage, isUuid,
  normalizeCadastroAdministrador, sameUuid, type Administrador,
} from "../model/administrador.ts";

export const ADMIN_RELAY_TIMEOUT_MS = 5_000;
export const MAX_ADMIN_BODY_BYTES = 8_192;

function fail(status: number, code: string): Response {
  return Response.json({ code }, { status, headers: { "Cache-Control": "no-store" } });
}

function project(item: Administrador): Administrador {
  return {
    id: item.id, nome: item.nome, email: item.email, empresaId: item.empresaId,
    estado: item.estado, habilitada: item.habilitada,
    createdAt: item.createdAt, updatedAt: item.updatedAt,
  };
}

export async function readBoundedAdminBody(request: Request, timeoutMs: number): Promise<unknown | null> {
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
      if (size > MAX_ADMIN_BODY_BYTES) return null;
      chunks.push(next.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
  } catch { return null; }
  finally {
    if (timer) clearTimeout(timer);
    if (completed) reader.releaseLock();
    else void reader.cancel().catch(() => {});
  }
}

export async function relayAdministradores(
  request: Request, empresaId: string, method: "GET" | "POST", backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch, timeoutMs = ADMIN_RELAY_TIMEOUT_MS,
): Promise<Response> {
  if (request.method !== method) return fail(405, "METHOD_NOT_ALLOWED");
  if (!isUuid(empresaId)) return fail(400, "INVALID_REQUEST");
  const url = new URL(request.url);
  const params = url.searchParams;
  if (method === "GET") {
    for (const key of params.keys()) {
      if (!["pagina", "limite"].includes(key) || params.getAll(key).length !== 1)
        return fail(400, "INVALID_QUERY");
    }
    for (const [key, max] of [["pagina", 100000], ["limite", 100]] as const) {
      const value = params.get(key);
      if (value !== null && (!/^[1-9]\d*$/.test(value) || Number(value) > max))
        return fail(400, "INVALID_QUERY");
    }
  } else if (url.search) return fail(400, "INVALID_REQUEST");

  const origin = request.headers.get("origin");
  if (method === "POST" && (!origin || origin !== url.origin)) return fail(403, "ORIGIN_NOT_ALLOWED");
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401, "SESSION_INVALID");

  let body: ReturnType<typeof normalizeCadastroAdministrador> = null;
  if (method === "POST") {
    if (request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json")
      return fail(400, "INVALID_REQUEST");
    body = normalizeCadastroAdministrador(await readBoundedAdminBody(request, timeoutMs));
    if (!body) return fail(400, "INVALID_REQUEST");
  }
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503, "SERVICE_UNAVAILABLE");
  const destination = new URL(`/super-admin/empresas/${empresaId}/administradores`, base);
  if (method === "GET") destination.search = params.toString();
  let response: Response;
  try {
    response = await backendRequest(destination, {
      method,
      headers: { Cookie: `${SESSION_COOKIE}=${token}`,
        ...(method === "POST" ? { Origin: origin!, "Content-Type": "application/json" } : {}) },
      ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
    });
  } catch { return fail(503, "SERVICE_UNAVAILABLE"); }
  if (response.status === 400) return fail(400, "INVALID_REQUEST");
  if (response.status === 401) return fail(401, "SESSION_INVALID");
  if (response.status === 403) return fail(403, "ACCESS_DENIED");
  if (response.status === 404) return fail(404, "EMPRESA_NOT_FOUND");
  if (response.status === 409) return fail(409, "ADMIN_CONFLICT");
  if (response.status === 500) return fail(500, "INTERNAL_ERROR");
  const expected = method === "POST" ? 201 : 200;
  if (response.status !== expected) return fail(503, "SERVICE_UNAVAILABLE");
  try {
    const data: unknown = await response.json();
    if (method === "POST") {
      if (!isAdministradorCriado(data) || !sameUuid(data.empresaId, empresaId)) return fail(503, "SERVICE_UNAVAILABLE");
      return Response.json({ id: data.id, empresaId: data.empresaId, estado: data.estado },
        { status: 201, headers: { "Cache-Control": "no-store" } });
    }
    if (!isAdministradoresPage(data) || data.itens.some((item) => !sameUuid(item.empresaId, empresaId)) ||
      data.pagina !== Number(params.get("pagina") ?? 1) || data.limite !== Number(params.get("limite") ?? 20))
      return fail(503, "SERVICE_UNAVAILABLE");
    return Response.json({ itens: data.itens.map(project), total: data.total,
      pagina: data.pagina, limite: data.limite }, { headers: { "Cache-Control": "no-store" } });
  } catch { return fail(503, "SERVICE_UNAVAILABLE"); }
}

export async function relayAdministradorDetail(
  request: Request, empresaId: string, usuarioId: string, backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch, timeoutMs = ADMIN_RELAY_TIMEOUT_MS,
): Promise<Response> {
  if (request.method !== "GET") return fail(405, "METHOD_NOT_ALLOWED");
  if (!isUuid(empresaId) || !isUuid(usuarioId) || new URL(request.url).search)
    return fail(400, "INVALID_REQUEST");
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401, "SESSION_INVALID");
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503, "SERVICE_UNAVAILABLE");
  let response: Response;
  try {
    response = await backendRequest(
      new URL(`/super-admin/empresas/${empresaId}/administradores/${usuarioId}`, base),
      { method: "GET", headers: { Cookie: `${SESSION_COOKIE}=${token}` }, cache: "no-store",
        redirect: "error", signal: AbortSignal.timeout(timeoutMs) },
    );
  } catch { return fail(503, "SERVICE_UNAVAILABLE"); }
  if (response.status === 400) return fail(400, "INVALID_REQUEST");
  if (response.status === 401) return fail(401, "SESSION_INVALID");
  if (response.status === 403) return fail(403, "ACCESS_DENIED");
  if (response.status === 404) return fail(404, "ADMIN_NOT_FOUND");
  if (response.status === 500) return fail(500, "INTERNAL_ERROR");
  if (response.status !== 200) return fail(503, "SERVICE_UNAVAILABLE");
  try {
    const data: unknown = await response.json();
    if (!isAdministrador(data) || !sameUuid(data.empresaId, empresaId) || !sameUuid(data.id, usuarioId))
      return fail(503, "SERVICE_UNAVAILABLE");
    return Response.json(project(data), { headers: { "Cache-Control": "no-store" } });
  } catch { return fail(503, "SERVICE_UNAVAILABLE"); }
}
