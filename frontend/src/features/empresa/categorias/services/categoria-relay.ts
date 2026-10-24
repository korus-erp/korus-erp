import { readSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie.ts";
import { resolveBackendBaseUrl } from "../../../session/services/session-service.ts";
import {
  hasOnlySingleParams,
  isUuid,
  relayEmpresaGet,
  validPaginationParams,
} from "../../services/empresa-get-relay.ts";
import { isCategoria, normalizeCategoriaInput } from "../model/categoria.ts";

export const CATEGORIA_BODY_LIMIT_BYTES = 65_536;
export const CATEGORIA_RELAY_TIMEOUT_MS = 5_000;

function fail(status: number, code: string): Response {
  return Response.json(
    { code },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function invalidRequest(): Promise<Response> {
  return Promise.resolve(fail(400, "INVALID_REQUEST"));
}

function validCategoriasQuery(params: URLSearchParams): boolean {
  const busca = params.get("busca");
  return hasOnlySingleParams(params, ["busca", "pagina", "limite"]) &&
    validPaginationParams(params) && (busca === null || !!busca.trim());
}

async function readBody(request: Request, timeoutMs: number): Promise<unknown | null> {
  if (!request.body) return null;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try {
    reader = request.body.getReader();
  } catch {
    return null;
  }
  let size = 0;
  let completed = false;
  let emptyChunks = 0;
  const chunks: Uint8Array[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    for (;;) {
      const next = await Promise.race([reader.read(), timeout]);
      if (next === null) return null;
      if (next.done) {
        completed = true;
        break;
      }
      if (!next.value.byteLength) {
        if (++emptyChunks > 16) return null;
        continue;
      }
      emptyChunks = 0;
      size += next.value.byteLength;
      if (size > CATEGORIA_BODY_LIMIT_BYTES) return null;
      chunks.push(next.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
    if (completed) reader.releaseLock();
    else void reader.cancel().catch(() => {});
  }
}

export function relayListaCategorias(
  request: Request,
  backendUrl: string | undefined,
  empresaId: string,
  filialId: string,
  backendRequest: typeof fetch = fetch,
): Promise<Response> {
  if (!isUuid(empresaId) || !isUuid(filialId)) return invalidRequest();
  return relayEmpresaGet(
    request,
    backendUrl,
    `/empresas/${empresaId}/filiais/${filialId}/categorias`,
    validCategoriasQuery,
    backendRequest,
  );
}

export function relayCategoriasConsolidadas(
  request: Request,
  backendUrl: string | undefined,
  empresaId: string,
  backendRequest: typeof fetch = fetch,
): Promise<Response> {
  if (!isUuid(empresaId)) return invalidRequest();
  return relayEmpresaGet(
    request,
    backendUrl,
    `/empresas/${empresaId}/categorias`,
    validCategoriasQuery,
    backendRequest,
  );
}

async function relayMutation(
  request: Request,
  method: "POST" | "PATCH",
  backendUrl: string | undefined,
  empresaId: string,
  filialId: string,
  categoriaId: string | undefined,
  backendRequest: typeof fetch,
  timeoutMs: number,
): Promise<Response> {
  if (request.method !== method) return fail(405, "METHOD_NOT_ALLOWED");
  if (!isUuid(empresaId) || !isUuid(filialId) ||
    (categoriaId !== undefined && !isUuid(categoriaId))) {
    return fail(400, "INVALID_REQUEST");
  }
  const requestUrl = new URL(request.url);
  if (requestUrl.search) return fail(400, "INVALID_REQUEST");
  const origin = request.headers.get("origin");
  if (!origin || origin !== requestUrl.origin) return fail(403, "ORIGIN_NOT_ALLOWED");
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401, "SESSION_INVALID");
  if (request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !==
    "application/json") {
    return fail(400, "INVALID_REQUEST");
  }
  const body = normalizeCategoriaInput(await readBody(request, timeoutMs));
  if (!body) return fail(400, "INVALID_REQUEST");
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503, "SERVICE_UNAVAILABLE");
  const suffix = categoriaId ? `/categorias/${categoriaId}` : "/categorias";
  const destination = new URL(
    `/empresas/${empresaId}/filiais/${filialId}${suffix}`,
    base,
  );
  let response: Response;
  try {
    response = await backendRequest(destination, {
      method,
      headers: {
        Cookie: `${SESSION_COOKIE}=${token}`,
        Origin: origin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return fail(503, "SERVICE_UNAVAILABLE");
  }
  if (response.status === 400) return fail(400, "INVALID_REQUEST");
  if (response.status === 401) return fail(401, "SESSION_INVALID");
  if (response.status === 403) return fail(403, "ACCESS_DENIED");
  if (response.status === 404) return fail(404, "CATEGORY_NOT_FOUND");
  if (response.status === 409) return fail(409, "CATEGORY_CONFLICT");
  const expected = method === "POST" ? 201 : 200;
  if (response.status !== expected) return fail(503, "SERVICE_UNAVAILABLE");
  try {
    const categoria: unknown = await response.json();
    if (!isCategoria(categoria) || categoria.empresaId !== empresaId ||
      (categoriaId && categoria.id !== categoriaId)) {
      return fail(503, "SERVICE_UNAVAILABLE");
    }
    return Response.json(categoria, {
      status: expected,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return fail(503, "SERVICE_UNAVAILABLE");
  }
}

export function relayCriarCategoria(
  request: Request,
  backendUrl: string | undefined,
  empresaId: string,
  filialId: string,
  backendRequest: typeof fetch = fetch,
  timeoutMs = CATEGORIA_RELAY_TIMEOUT_MS,
): Promise<Response> {
  return relayMutation(
    request,
    "POST",
    backendUrl,
    empresaId,
    filialId,
    undefined,
    backendRequest,
    timeoutMs,
  );
}

export function relayEditarCategoria(
  request: Request,
  backendUrl: string | undefined,
  empresaId: string,
  filialId: string,
  categoriaId: string,
  backendRequest: typeof fetch = fetch,
  timeoutMs = CATEGORIA_RELAY_TIMEOUT_MS,
): Promise<Response> {
  return relayMutation(
    request,
    "PATCH",
    backendUrl,
    empresaId,
    filialId,
    categoriaId,
    backendRequest,
    timeoutMs,
  );
}
