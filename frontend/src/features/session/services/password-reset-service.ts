import { resolveBackendBaseUrl } from "./session-service.ts";

export class PasswordResetError extends Error {
  readonly kind: "invalid" | "rate-limited" | "unavailable";
  constructor(kind: "invalid" | "rate-limited" | "unavailable") {
    super(kind);
    this.name = "PasswordResetError";
    this.kind = kind;
  }
}

async function send(
  path: "recuperacao" | "redefinicao",
  body: { email: string } | { token: string; senha: string },
  backendUrl: string | undefined,
) {
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) throw new PasswordResetError("unavailable");
  try {
    // Browser supplies Origin and its real IP; no BFF or forwarded-IP trust.
    const response = await fetch(new URL(`/auth/${path}`, base), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 400) throw new PasswordResetError("invalid");
    if (response.status === 429) throw new PasswordResetError("rate-limited");
    const expected = path === "recuperacao" ? "RECEBIDO" : "REDEFINIDA";
    if (
      response.status !== (path === "recuperacao" ? 202 : 200) ||
      (await response.json()).estado !== expected
    )
      throw new PasswordResetError("unavailable");
  } catch (error) {
    if (error instanceof PasswordResetError) throw error;
    throw new PasswordResetError("unavailable");
  }
}

export const requestPasswordReset = (
  email: string,
  backendUrl: string | undefined,
) => send("recuperacao", { email }, backendUrl);
export const resetPassword = (
  token: string,
  senha: string,
  backendUrl: string | undefined,
) => send("redefinicao", { token, senha }, backendUrl);

export function passwordResetErrorMessage(error: unknown) {
  if (error instanceof PasswordResetError && error.kind === "rate-limited")
    return "Você fez muitas tentativas. Aguarde um minuto antes de tentar novamente.";
  if (error instanceof PasswordResetError && error.kind === "invalid")
    return "O link é inválido, expirou ou já foi utilizado, ou a senha não atende aos requisitos. Confira os dados ou solicite um novo link.";
  return "Não foi possível concluir agora. Tente novamente em instantes.";
}
