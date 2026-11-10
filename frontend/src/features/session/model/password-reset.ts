export type RecoveryFieldErrors = { email?: string };

export type RecoveryValidation =
  | { valid: true; email: string }
  | { valid: false; errors: RecoveryFieldErrors };

export type NewPasswordFieldErrors = {
  confirmacaoSenha?: string;
  senha?: string;
};

export type NewPasswordValidation =
  | { valid: true }
  | { valid: false; errors: NewPasswordFieldErrors };

const EMAIL_FORMAT = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export function validateRecoveryEmail(
  emailValue: FormDataEntryValue | null,
): RecoveryValidation {
  const email = typeof emailValue === "string" ? emailValue.trim() : "";

  if (!email) {
    return { valid: false, errors: { email: "Informe seu e-mail." } };
  }
  if (email.length > 254 || !EMAIL_FORMAT.test(email)) {
    return {
      valid: false,
      errors: { email: "Informe um e-mail válido." },
    };
  }

  return { valid: true, email };
}

export function validateNewPasswordFields(
  senhaValue: FormDataEntryValue | null,
  confirmacaoValue: FormDataEntryValue | null,
): NewPasswordValidation {
  const senha = typeof senhaValue === "string" ? senhaValue : "";
  const confirmacao =
    typeof confirmacaoValue === "string" ? confirmacaoValue : "";
  const errors: NewPasswordFieldErrors = {};

  if (!senha) {
    errors.senha = "Informe a nova senha.";
  }
  if (!confirmacao) {
    errors.confirmacaoSenha = "Confirme a nova senha.";
  } else if (senha && confirmacao !== senha) {
    errors.confirmacaoSenha = "As senhas não coincidem.";
  }

  return Object.keys(errors).length > 0
    ? { valid: false, errors }
    : { valid: true };
}
