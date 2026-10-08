import { isIdentidadeAutenticada, type SessionResult } from "../model/session.ts";

export const SESSION_TIMEOUT_MS = 5_000;

export async function consultSession(
  sessionCookie: string | undefined,
  backendUrl: string | undefined,
  request: typeof fetch = fetch,
  timeoutMs = SESSION_TIMEOUT_MS,
): Promise<SessionResult> {
  if (!sessionCookie || !/^[A-Za-z0-9_-]{43}$/.test(sessionCookie)) {
    return { status: "unauthenticated" };
  }

  let baseUrl: URL;
  try {
    if (!backendUrl) return { status: "unavailable" };
    baseUrl = new URL(backendUrl);
    if (
      !["http:", "https:"].includes(baseUrl.protocol) ||
      baseUrl.origin !== backendUrl ||
      baseUrl.username || baseUrl.password
    ) return { status: "unavailable" };
  } catch {
    return { status: "unavailable" };
  }

  try {
    const response = await request(new URL("/auth/session", baseUrl), {
      method: "GET",
      headers: { Cookie: `korus_session=${sessionCookie}` },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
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
