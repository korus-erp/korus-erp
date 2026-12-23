import { resolveBackendBaseUrl } from "./session-service.ts";
import {
  clearedSessionCookie,
  isClearedSessionSetCookie,
  readSessionToken,
  requiresSecureSessionCookie,
  SESSION_COOKIE,
} from "./session-cookie.ts";

export const LOGOUT_RELAY_TIMEOUT_MS = 5_000;

function responseWithCode(
  status: number,
  code: string,
  sessionCookie?: string,
): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (sessionCookie) headers["Set-Cookie"] = sessionCookie;
  return Response.json({ code }, { status, headers });
}

export async function relayLogout(
  request: Request,
  backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch,
  timeoutMs = LOGOUT_RELAY_TIMEOUT_MS,
): Promise<Response> {
  const requestUrl = new URL(request.url);
  const secure = requiresSecureSessionCookie(requestUrl);
  const origin = request.headers.get("origin");
  if (!origin || origin !== requestUrl.origin) {
    return responseWithCode(403, "ORIGIN_NOT_ALLOWED");
  }

  const sessionToken = readSessionToken(request.headers.get("cookie"));
  if (!sessionToken) {
    return responseWithCode(
      401,
      "SESSION_INVALID",
      clearedSessionCookie(secure),
    );
  }

  const baseUrl = resolveBackendBaseUrl(backendUrl);
  if (!baseUrl) return responseWithCode(503, "SERVICE_UNAVAILABLE");

  let response: Response;
  try {
    response = await backendRequest(new URL("/auth/logout", baseUrl), {
      method: "POST",
      headers: {
        Cookie: `${SESSION_COOKIE}=${sessionToken}`,
        Origin: origin,
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return responseWithCode(503, "SERVICE_UNAVAILABLE");
  }

  if (response.status !== 204 && response.status !== 401) {
    return responseWithCode(503, "SERVICE_UNAVAILABLE");
  }

  const clearedCookie = response.headers.get("set-cookie");
  if (!isClearedSessionSetCookie(clearedCookie, secure)) {
    return responseWithCode(503, "SERVICE_UNAVAILABLE");
  }

  if (response.status === 401) {
    return responseWithCode(401, "SESSION_INVALID", clearedCookie);
  }

  return new Response(null, {
    status: 204,
    headers: {
      "Cache-Control": "no-store",
      "Set-Cookie": clearedCookie,
    },
  });
}
