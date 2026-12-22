import { consultSession, resolveBackendBaseUrl } from "@/features/session/services/session-service";
import { readSessionToken, SESSION_COOKIE } from "@/features/session/services/session-cookie";

import { relayModuleDisabled } from "../../services/empresa-get-relay";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fail(status: number) {
  return Response.json({ code: status === 409 ? "CONFLICT" : "REQUEST_FAILED" },
    { status, headers: { "Cache-Control": "no-store" } });
}
async function boundedBody(request: Request): Promise<string | null> {
  if (!request.body || request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return null;
  const reader = request.body.getReader();
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  const signal = AbortSignal.timeout(5000);
  const abort = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    while (!signal.aborted) {
      const next = await reader.read();
      if (next.done) {
        if (signal.aborted) return null;
        const all = new Uint8Array(bytes);
        let offset = 0;
        for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.byteLength; }
        return JSON.stringify(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(all)));
      }
      bytes += next.value.byteLength;
      if (bytes > 16384) return null;
      chunks.push(next.value);
    }
    return null;
  } catch { return null; }
  finally { signal.removeEventListener("abort", abort); void reader.cancel().catch(() => {}); }
}
export async function relayLocais(request: Request, path: string[], backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch): Promise<Response> {
  const url = new URL(request.url);
  const mutation = request.method !== "GET";
  const root = path.length === 0;
  const recurso = path.length === 1 ? path[0] : "";
  const permitted = request.method === "GET" ? root || ["filiais", "produtos", "saldos", "movimentos"].includes(recurso)
    : request.method === "POST" ? root || recurso === "movimentos"
    : request.method === "PATCH" && uuid.test(recurso);
  if (!permitted) return fail(404);
  const origin = request.headers.get("origin");
  if (mutation && origin !== url.origin) return fail(403);
  const allowed = new Set(["filialId", "busca", "ativo", "produtoId", "localId", "pagina", "limite"]);
  for (const key of url.searchParams.keys()) {
    if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) return fail(400);
  }
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401);
  const session = await consultSession(token, backendUrl, backendRequest);
  if (session.status !== "authenticated") return fail(session.status === "unavailable" ? 503 : 401);
  const identity = session.identity;
  if (identity.perfil === "SUPER_ADMIN" || !identity.empresaId) return fail(403);
  const filial = url.searchParams.get("filialId");
  if (recurso === "filiais" && identity.perfil !== "ADMINISTRADOR") return fail(403);
  if (recurso !== "filiais" && (!filial || !uuid.test(filial) ||
    (identity.perfil === "OPERACIONAL" && filial !== identity.filialId))) return fail(403);
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503);
  const prefix = `/empresas/${identity.empresaId}/filiais`;
  const endpoint = recurso === "filiais" ? prefix : recurso === "produtos" ? `${prefix}/${filial}/produtos`
    : `${prefix}/${filial}/locais${root ? "" : `/${recurso}`}`;
  const destination = new URL(endpoint, base);
  url.searchParams.delete("filialId");
  destination.search = url.searchParams.toString();
  const body = mutation ? await boundedBody(request) : undefined;
  if (body === null) return fail(400);
  try {
    const result = await backendRequest(destination, { method: request.method,
      headers: { Cookie: `${SESSION_COOKIE}=${token}`, ...(mutation ? { Origin: origin!, "Content-Type": "application/json" } : {}) },
      ...(mutation ? { body } : {}), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000) });
    const modulo = await relayModuleDisabled(result);
    if (modulo) return modulo;
    if (!result.ok) return fail([400, 401, 403, 404, 409].includes(result.status) ? result.status : 503);
    return Response.json(await result.json(), { status: result.status, headers: { "Cache-Control": "no-store" } });
  } catch { return fail(503); }
}
