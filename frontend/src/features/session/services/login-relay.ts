import { isIdentidadeAutenticada } from "../model/session.ts";
import { resolveBackendBaseUrl } from "./session-service.ts";
import { isActiveSessionSetCookie, requiresSecureSessionCookie } from "./session-cookie.ts";
import { resolveLoginProxy } from "./login-proxy.ts";

export const LOGIN_RELAY_TIMEOUT_MS = 5_000;

function errorResponse(
  status: number,
  code: string,
  retryAfter?: string,
  requestId?: string,
  diagnosticReason?: string,
): Response {
  if (status === 503) {
    console.warn({
      event: "login_bff_unavailable",
      statusCode: 503,
      ...(diagnosticReason ? { reason: diagnosticReason } : {}),
    });
  }
  const headers = new Headers({ "Cache-Control": "no-store" });
  if ((status === 429 || status === 503) && retryAfter) headers.set("Retry-After", retryAfter);
  return Response.json(
    status === 429 || status === 503 ? {
      statusCode: status, code: status === 429 ? "VALIDATION" : "INTERNAL",
      message: status === 429 ? "Muitas tentativas de acesso. Tente novamente mais tarde." : "Autenticação temporariamente indisponível. Tente novamente mais tarde.",
      requestId: requestId ?? crypto.randomUUID(),
    } : { code },
    { status, headers },
  );
}

export async function relayLogin(
  request: Request,
  backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch,
  timeoutMs = LOGIN_RELAY_TIMEOUT_MS,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<Response> {
  const requestUrl = new URL(request.url);
  const requestOrigin = requestUrl.origin;
  const origin = request.headers.get("origin");
  if (!origin || origin !== requestOrigin) {
    return errorResponse(403, "ORIGIN_NOT_ALLOWED");
  }

  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return errorResponse(400, "INVALID_REQUEST");
  }

  const baseUrl = resolveBackendBaseUrl(backendUrl, environment.NODE_ENV);
  if (!baseUrl) {
    const reason = environment.NODE_ENV === "production" && resolveBackendBaseUrl(backendUrl, "development")
      ? "insecure_production_backend_url" : "invalid_backend_url";
    return errorResponse(503, "SERVICE_UNAVAILABLE", undefined, undefined, reason);
  }
  const proxy = resolveLoginProxy(request, requestOrigin, baseUrl.origin, environment);
  if (!proxy.ok) return errorResponse(503, "SERVICE_UNAVAILABLE", "30", undefined, proxy.reason);

  let response: Response;
  try {
    response = await backendRequest(new URL("/auth/login", baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        ...proxy.headers,
      },
      body: await request.text(),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return errorResponse(503, "SERVICE_UNAVAILABLE", undefined, undefined, "upstream_transport_failed");
  }

  if (response.status === 400) return errorResponse(400, "INVALID_REQUEST");
  if (response.status === 401) {
    return errorResponse(401, "INVALID_CREDENTIALS");
  }
  if (response.status === 403) return errorResponse(403, "AUTHORIZATION");
  if (response.status === 429 || response.status === 503) {
    const raw = response.headers.get("Retry-After");
    const retry = raw && /^[1-9][0-9]{0,4}$/.test(raw) && Number(raw) <= 86400 ? raw : undefined;
    let requestId: string | undefined;
    try {
      const body: unknown = await response.json();
      if (body && typeof body === "object" && "requestId" in body && typeof body.requestId === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(body.requestId)) requestId = body.requestId;
    } catch { /* Discard arbitrary upstream error payloads. */ }
    return errorResponse(response.status, "", retry, requestId);
  }
  if (!response.ok) return errorResponse(503, "SERVICE_UNAVAILABLE");

  try {
    const identity: unknown = await response.json();
    const sessionCookie = response.headers.get("set-cookie");
    const secure = requiresSecureSessionCookie(requestUrl, environment.NODE_ENV);
    if (!isIdentidadeAutenticada(identity) || !isActiveSessionSetCookie(sessionCookie, secure)) {
      return errorResponse(503, "SERVICE_UNAVAILABLE");
    }

    return Response.json(identity, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": sessionCookie,
      },
    });
  } catch {
    return errorResponse(503, "SERVICE_UNAVAILABLE");
  }
}
