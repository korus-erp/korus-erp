import { resolveBackendBaseUrl } from "./session-service.ts";

export type ActivationErrorKind =
  "invalid-invite" | "rate-limited" | "unavailable";

export class ActivationError extends Error {
  readonly kind: ActivationErrorKind;
  constructor(kind: ActivationErrorKind) {
    super(kind);
    this.name = "ActivationError";
    this.kind = kind;
  }
}

async function requestActivation(
  path: "ativacao" | "ativacao/validar",
  body: { token: string; senha?: string },
  expectedState: "ATIVA" | "VALIDO",
  backendUrl: string | undefined,
  request: typeof fetch,
  signal?: AbortSignal,
): Promise<void> {
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) throw new ActivationError("unavailable");
  let response: Response;
  try {
    // Direct browser request preserves the caller IP for the backend limiter.
    response = await request(new URL(`/auth/${path}`, base), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
        : AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ActivationError("unavailable");
  }
  if (response.status === 400) throw new ActivationError("invalid-invite");
  if (response.status === 429) throw new ActivationError("rate-limited");
  if (!response.ok) throw new ActivationError("unavailable");
  try {
    if ((await response.json()).estado !== expectedState) throw new Error();
  } catch {
    throw new ActivationError("unavailable");
  }
}

export function activateAccount(
  token: string,
  senha: string,
  backendUrl: string | undefined,
  request: typeof fetch = fetch,
) {
  return requestActivation(
    "ativacao",
    { token, senha },
    "ATIVA",
    backendUrl,
    request,
  );
}

export function validateActivationInvite(
  token: string,
  backendUrl: string | undefined,
  request: typeof fetch = fetch,
  signal?: AbortSignal,
) {
  return requestActivation(
    "ativacao/validar",
    { token },
    "VALIDO",
    backendUrl,
    request,
    signal,
  );
}
