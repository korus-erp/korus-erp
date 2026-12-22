import { resolveBackendBaseUrl } from "../../session/services/session-service.ts";
import {
  readSessionToken,
  SESSION_COOKIE,
} from "../../session/services/session-cookie.ts";
export { isUuid } from "../model/identifiers.ts";

export const EMPRESA_GET_TIMEOUT_MS = 5_000;

export function hasOnlySingleParams(
  params: URLSearchParams,
  allowed: readonly string[],
): boolean {
  const allowedNames = new Set(allowed);
  for (const key of params.keys()) {
    if (!allowedNames.has(key) || params.getAll(key).length !== 1) return false;
  }
  return true;
}

export function validPaginationParams(params: URLSearchParams): boolean {
  for (const [key, maximum] of [
    ["pagina", 100_000],
    ["limite", 100],
  ] as const) {
    const value = params.get(key);
    if (value !== null && (!/^[1-9]\d*$/.test(value) || Number(value) > maximum)) {
      return false;
    }
  }
  return true;
}

function errorResponse(status: number, code: string): Response {
  return Response.json(
    { code },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function relayModuleDisabled(
  response: Response,
  headers: HeadersInit = { "Cache-Control": "no-store" },
): Promise<Response | null> {
  if (response.status !== 403) return null;

  const body: unknown = await response.json().catch(() => null);
  if (!body || typeof body !== "object" ||
    !("code" in body) || body.code !== "MODULE_DISABLED" ||
    !("requestId" in body) || typeof body.requestId !== "string") {
    return null;
  }
  return Response.json({
    statusCode: 403,
    code: body.code,
    message: "Este módulo não está habilitado para a empresa.",
    requestId: body.requestId,
  }, { status: 403, headers });
}

export async function relayEmpresaGet(
  request: Request,
  backendUrl: string | undefined,
  backendPath: string,
  validateQuery: (params: URLSearchParams) => boolean,
  backendRequest: typeof fetch = fetch,
  timeoutMs = EMPRESA_GET_TIMEOUT_MS,
): Promise<Response> {
  const params = new URL(request.url).searchParams;
  if (!validateQuery(params)) return errorResponse(400, "INVALID_QUERY");

  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return errorResponse(401, "SESSION_INVALID");
  const baseUrl = resolveBackendBaseUrl(backendUrl);
  if (!baseUrl) return errorResponse(503, "SERVICE_UNAVAILABLE");

  const url = new URL(backendPath, baseUrl);
  url.search = params.toString();
  let response: Response;
  try {
    response = await backendRequest(url, {
      method: "GET",
      headers: { Cookie: `${SESSION_COOKIE}=${token}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return errorResponse(503, "SERVICE_UNAVAILABLE");
  }

  if (response.status === 400) return errorResponse(400, "INVALID_QUERY");
  if (response.status === 401) return errorResponse(401, "SESSION_INVALID");
  if (response.status === 403)
    return (await relayModuleDisabled(response)) ?? errorResponse(403, "ACCESS_DENIED");
  if (response.status === 404) return errorResponse(404, "NOT_FOUND");
  if (!response.ok) return errorResponse(503, "SERVICE_UNAVAILABLE");

  try {
    return Response.json(await response.json(), {
      status: response.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return errorResponse(503, "SERVICE_UNAVAILABLE");
  }
}
