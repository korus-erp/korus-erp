import {
  validateNewPasswordFields,
  type NewPasswordFieldErrors,
} from "./password-reset.ts";

export function isActivationToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function activationTokenFromFragment(
  fragment: string,
): string | undefined {
  const parameters = new URLSearchParams(fragment.replace(/^#/, ""));
  const tokens = parameters.getAll("token");
  return tokens.length === 1 && isActivationToken(tokens[0])
    ? tokens[0]
    : undefined;
}

export function validateActivationPassword(
  senha: FormDataEntryValue | null,
  confirmacao: FormDataEntryValue | null,
) {
  const validation = validateNewPasswordFields(senha, confirmacao);
  const errors: NewPasswordFieldErrors = validation.valid
    ? {}
    : { ...validation.errors };
  if (
    typeof senha === "string" &&
    (senha.length < 8 ||
      senha.length > 36 ||
      !/\p{L}/u.test(senha) ||
      !/[0-9]/.test(senha))
  ) {
    errors.senha = "Use de 8 a 36 caracteres, incluindo letras e números.";
  }
  return Object.keys(errors).length
    ? { valid: false as const, errors }
    : { valid: true as const };
}
