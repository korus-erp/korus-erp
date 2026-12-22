import { readSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie.ts";
import { resolveBackendBaseUrl } from "../../../session/services/session-service.ts";
import { hasOnlySingleParams, isUuid, relayModuleDisabled, validPaginationParams } from "../../services/empresa-get-relay.ts";
import { readJsonBody } from "../../services/request-body.ts";
import { isProduto, isProdutoExcluido } from "../model/produto.ts";
import { normalizeProdutoInput } from "../model/produto-input.ts";
import { isUnidadeFisica, isUnidadesPage, normalizeUnidadeInput } from "../model/unidade-fisica.ts";

type CatalogoTarget = {
  empresaId: string; filialId: string; recurso: "produtos" | "unidades-fisicas"; id?: string;
};
function fail(status: number, code: string): Response {
  return Response.json({ code }, { status, headers: { "Cache-Control": "no-store" } });
}

async function hasEmptyBody(request: Request, timeoutMs: number): Promise<boolean> {
  if (!request.body) return true;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try { reader = request.body.getReader(); } catch { return false; }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
  let completed = false;
  try {
    for (let chunks = 0; chunks <= 16; chunks++) {
      const next = await Promise.race([reader.read(), timeout]);
      if (!next) return false;
      if (next.done) { completed = true; return true; }
      if (next.value.byteLength) return false;
    }
    return false;
  } catch { return false; }
  finally {
    if (timer) clearTimeout(timer);
    if (completed) reader.releaseLock();
    else void reader.cancel().catch(() => {});
  }
}

export async function relayCatalogoItem(
  request: Request, backendUrl: string | undefined, target: CatalogoTarget,
  backendRequest: typeof fetch = fetch, timeoutMs = 5_000,
): Promise<Response> {
  const { empresaId, filialId, recurso, id } = target;
  const method = request.method;
  const unidade = recurso === "unidades-fisicas";
  const validMethod = method === "GET" || (method === "POST" && !id) || ((method === "PATCH" || method === "DELETE") && !!id && !unidade);
  if (!validMethod) return fail(405, "METHOD_NOT_ALLOWED");
  if (![empresaId, filialId, ...(id ? [id] : [])].every(isUuid)) return fail(400, "INVALID_REQUEST");
  const url = new URL(request.url);
  const params = url.searchParams;
  if (method === "GET" && unidade && !id) {
    if (!hasOnlySingleParams(params, ["produtoId", "pagina", "limite"]) || !validPaginationParams(params) ||
      (params.has("produtoId") && !isUuid(params.get("produtoId")!))) return fail(400, "INVALID_QUERY");
  } else if (url.search) return fail(400, "INVALID_QUERY");
  const origin = request.headers.get("origin");
  if (method !== "GET" && (!origin || origin !== url.origin)) return fail(403, "ORIGIN_NOT_ALLOWED");
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401, "SESSION_INVALID");
  let body: unknown;
  if (method === "POST" || method === "PATCH") {
    if (request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") return fail(400, "INVALID_REQUEST");
    const raw = await readJsonBody(request, timeoutMs);
    body = unidade ? normalizeUnidadeInput(raw) : normalizeProdutoInput(raw, method === "PATCH");
    if (!body) return fail(400, "INVALID_REQUEST");
  }
  if (method === "DELETE" && !await hasEmptyBody(request, timeoutMs)) return fail(400, "INVALID_REQUEST");
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503, "SERVICE_UNAVAILABLE");
  const destination = new URL(`/empresas/${empresaId}/filiais/${filialId}/${recurso}${id ? `/${id}` : ""}`, base);
  destination.search = params.toString();
  let response: Response;
  try {
    response = await backendRequest(destination, {
      method, headers: { Cookie: `${SESSION_COOKIE}=${token}`,
        ...(method === "GET" ? {} : { Origin: origin! }),
        ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
    });
  } catch { return fail(503, "SERVICE_UNAVAILABLE"); }
  const modulo = await relayModuleDisabled(response);
  if (modulo) return modulo;
  const errors: Record<number, string> = { 400: "INVALID_REQUEST", 401: "SESSION_INVALID", 403: "ACCESS_DENIED", 404: "NOT_FOUND", 409: "CONFLICT" };
  if (errors[response.status]) return fail(response.status, errors[response.status]);
  const expected = method === "POST" ? 201 : 200;
  if (response.status !== expected) return fail(503, "SERVICE_UNAVAILABLE");
  try {
    const value: unknown = await response.json();
    const scoped = (item: { empresaId: string; filialId: string; id: string }) =>
      item.empresaId.toLowerCase() === empresaId.toLowerCase() && item.filialId.toLowerCase() === filialId.toLowerCase() &&
      (!id || item.id.toLowerCase() === id.toLowerCase());
    let valid = false;
    if (method === "DELETE") valid = isProdutoExcluido(value) && value.id.toLowerCase() === id!.toLowerCase();
    else if (!unidade) valid = isProduto(value) && scoped(value);
    else if (method === "GET" && !id) {
      valid = isUnidadesPage(value) && value.pagina === Number(params.get("pagina") ?? 1) &&
        value.limite === Number(params.get("limite") ?? 20) && value.itens.every((item) => scoped(item) &&
          (!params.has("produtoId") || item.produtoId.toLowerCase() === params.get("produtoId")!.toLowerCase()));
    } else valid = isUnidadeFisica(value) && scoped(value) &&
      (method !== "POST" || value.produtoId.toLowerCase() === (body as { produtoId: string }).produtoId.toLowerCase());
    if (!valid) return fail(503, "SERVICE_UNAVAILABLE");
    return Response.json(value, { status: expected, headers: { "Cache-Control": "no-store" } });
  } catch { return fail(503, "SERVICE_UNAVAILABLE"); }
}
