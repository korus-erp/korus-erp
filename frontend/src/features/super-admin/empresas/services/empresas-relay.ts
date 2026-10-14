import { resolveBackendBaseUrl } from "../../../session/services/session-service.ts";
import { readSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie.ts";

export const EMPRESAS_RELAY_TIMEOUT_MS = 5_000;

function errorResponse(status: number, code: string): Response {
  return Response.json({ code }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function relayEmpresas(
  request: Request,
  backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch,
  timeoutMs = EMPRESAS_RELAY_TIMEOUT_MS,
): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const allowed = new Set(["busca", "cnpj", "status", "pagina", "limite"]);
  for (const key of params.keys()) {
    if (!allowed.has(key) || params.getAll(key).length !== 1) {
      return errorResponse(400, "INVALID_QUERY");
    }
  }
  const status = params.get("status");
  if (status !== null && status !== "ATIVA" && status !== "BLOQUEADA") {
    return errorResponse(400, "INVALID_QUERY");
  }
  for (const [key, max] of [["pagina", 100000], ["limite", 100]] as const) {
    const value = params.get(key);
    if (value !== null && (!/^[1-9]\d*$/.test(value) || Number(value) > max)) {
      return errorResponse(400, "INVALID_QUERY");
    }
  }

  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return errorResponse(401, "SESSION_INVALID");
  const baseUrl = resolveBackendBaseUrl(backendUrl);
  if (!baseUrl) return errorResponse(503, "SERVICE_UNAVAILABLE");

  const url = new URL("/super-admin/empresas", baseUrl);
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
  if (response.status === 401) return errorResponse(401, "SESSION_INVALID");
  if (response.status === 403) return errorResponse(403, "ACCESS_DENIED");
  if (response.status === 400) return errorResponse(400, "INVALID_QUERY");
  if (!response.ok) return errorResponse(503, "SERVICE_UNAVAILABLE");
  try {
    return Response.json(await response.json(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return errorResponse(503, "SERVICE_UNAVAILABLE");
  }
}
