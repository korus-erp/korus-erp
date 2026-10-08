export type LoginCredentials = {
  email: string;
  senha: string;
};

export type LoginFieldErrors = Partial<Record<keyof LoginCredentials, string>>;

export type LoginValidation =
  | { valid: true; credentials: LoginCredentials }
  | { valid: false; errors: LoginFieldErrors };

const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+$/;

export function validateLoginFields(
  emailValue: FormDataEntryValue | null,
  senhaValue: FormDataEntryValue | null,
): LoginValidation {
  const email = typeof emailValue === "string" ? emailValue.trim() : "";
  const senha = typeof senhaValue === "string" ? senhaValue : "";
  const errors: LoginFieldErrors = {};

  if (!email) {
    errors.email = "Informe seu e-mail.";
  } else if (!EMAIL_FORMAT.test(email)) {
    errors.email = "Informe um e-mail válido.";
  }

  if (!senha) {
    errors.senha = "Informe sua senha.";
  }

  if (Object.keys(errors).length > 0) return { valid: false, errors };
  return { valid: true, credentials: { email, senha } };
}
