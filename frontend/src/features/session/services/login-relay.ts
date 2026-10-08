import { isIdentidadeAutenticada } from "../model/session.ts";
import { resolveBackendBaseUrl } from "./session-service.ts";
import { isActiveSessionSetCookie } from "./session-cookie.ts";

export const LOGIN_RELAY_TIMEOUT_MS = 5_000;

function errorResponse(status: number, code: string): Response {
  return Response.json(
    { code },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function relayLogin(
  request: Request,
  backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch,
  timeoutMs = LOGIN_RELAY_TIMEOUT_MS,
): Promise<Response> {
  const requestOrigin = new URL(request.url).origin;
  const origin = request.headers.get("origin");
  if (!origin || origin !== requestOrigin) {
    return errorResponse(403, "ORIGIN_NOT_ALLOWED");
  }

  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return errorResponse(400, "INVALID_REQUEST");
  }

  const baseUrl = resolveBackendBaseUrl(backendUrl);
  if (!baseUrl) return errorResponse(503, "SERVICE_UNAVAILABLE");

  let response: Response;
  try {
    response = await backendRequest(new URL("/auth/login", baseUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
      },
      body: await request.text(),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return errorResponse(503, "SERVICE_UNAVAILABLE");
  }

  if (response.status === 400) return errorResponse(400, "INVALID_REQUEST");
  if (response.status === 401) {
    return errorResponse(401, "INVALID_CREDENTIALS");
  }
  if (!response.ok) return errorResponse(503, "SERVICE_UNAVAILABLE");

  try {
    const identity: unknown = await response.json();
    const sessionCookie = response.headers.get("set-cookie");
    if (!isIdentidadeAutenticada(identity) || !isActiveSessionSetCookie(sessionCookie)) {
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
