export const LOGOUT_TIMEOUT_MS = 5_000;

export type LogoutResult =
  | { status: "logged-out" }
  | { status: "session-invalid" };

export class LogoutError extends Error {
  constructor() {
    super("unavailable");
    this.name = "LogoutError";
  }
}

export async function logout(
  request: typeof fetch = fetch,
  timeoutMs = LOGOUT_TIMEOUT_MS,
): Promise<LogoutResult> {
  let response: Response;
  try {
    response = await request("/api/auth/logout", {
      method: "POST",
      cache: "no-store",
      credentials: "same-origin",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new LogoutError();
  }

  if (response.status === 204) return { status: "logged-out" };
  if (response.status === 401) return { status: "session-invalid" };
  throw new LogoutError();
}
