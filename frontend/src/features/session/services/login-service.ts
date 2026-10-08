import {
  isIdentidadeAutenticada,
  type IdentidadeAutenticada,
} from "../model/session.ts";
import type { LoginCredentials } from "../model/login.ts";

export const LOGIN_TIMEOUT_MS = 5_000;

export type LoginErrorKind =
  | "invalid-credentials"
  | "invalid-request"
  | "unavailable";

export class LoginError extends Error {
  readonly kind: LoginErrorKind;

  constructor(kind: LoginErrorKind) {
    super(kind);
    this.name = "LoginError";
    this.kind = kind;
  }
}

export async function login(
  credentials: LoginCredentials,
  request: typeof fetch = fetch,
  timeoutMs = LOGIN_TIMEOUT_MS,
): Promise<IdentidadeAutenticada> {
  let response: Response;

  try {
    response = await request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: credentials.email,
        senha: credentials.senha,
      }),
      cache: "no-store",
      credentials: "same-origin",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new LoginError("unavailable");
  }

  if (response.status === 401) throw new LoginError("invalid-credentials");
  if (response.status === 400) throw new LoginError("invalid-request");
  if (!response.ok) throw new LoginError("unavailable");

  try {
    const identity: unknown = await response.json();
    if (!isIdentidadeAutenticada(identity)) throw new LoginError("unavailable");
    return identity;
  } catch (error) {
    if (error instanceof LoginError) throw error;
    throw new LoginError("unavailable");
  }
}
