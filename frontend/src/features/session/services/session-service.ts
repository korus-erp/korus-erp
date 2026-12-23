import { isIdentidadeAutenticada, type SessionResult } from "../model/session.ts";
import { isSessionToken, SESSION_COOKIE } from "./session-cookie.ts";

export const SESSION_TIMEOUT_MS = 5_000;

export function resolveBackendBaseUrl(
  backendUrl: string | undefined,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): URL | undefined {
  if (!backendUrl) return undefined;

  try {
    const baseUrl = new URL(backendUrl);
    if (
      !["http:", "https:"].includes(baseUrl.protocol) ||
      (nodeEnv === "production" && baseUrl.protocol !== "https:") ||
      baseUrl.origin !== backendUrl ||
      baseUrl.username ||
      baseUrl.password
    ) {
      return undefined;
    }
    return baseUrl;
  } catch {
    return undefined;
  }
}

export async function consultSession(
  sessionCookie: string | undefined,
  backendUrl: string | undefined,
  request: typeof fetch = fetch,
  timeoutMs = SESSION_TIMEOUT_MS,
  abortSignal?: AbortSignal,
): Promise<SessionResult> {
  if (!isSessionToken(sessionCookie)) {
    return { status: "unauthenticated" };
  }

  const baseUrl = resolveBackendBaseUrl(backendUrl);
  if (!baseUrl) return { status: "unavailable" };

  try {
    const response = await request(new URL("/auth/session", baseUrl), {
      method: "GET",
      headers: { Cookie: `${SESSION_COOKIE}=${sessionCookie}` },
      cache: "no-store",
      redirect: "error",
      signal: abortSignal
        ? AbortSignal.any([abortSignal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 401) return { status: "unauthenticated" };
    if (response.status === 403) return { status: "forbidden" };
    if (!response.ok) return { status: "unavailable" };
    const identity: unknown = await response.json();
    if (!isIdentidadeAutenticada(identity)) return { status: "unavailable" };
    return { status: "authenticated", identity };
  } catch {
    return { status: "unavailable" };
  }
}
