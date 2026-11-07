"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { AuthCard } from "./auth-card";
import { PasswordInput } from "./password-input";
import {
  validateNewPasswordFields,
  type NewPasswordFieldErrors,
} from "../model/password-reset";

const UNAVAILABLE_MESSAGE =
  "Não foi possível validar o link ou redefinir a senha porque o serviço ainda não está disponível.";

export function NewPasswordForm() {
  const notify = useToast();
  const [errors, setErrors] = useState<NewPasswordFieldErrors>({});
  const [submissionError, setSubmissionError] = useFeedbackState<string | undefined>(undefined, "warning");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const formData = new FormData(event.currentTarget);
    const validation = validateNewPasswordFields(
      formData.get("senha"),
      formData.get("confirmacaoSenha"),
    );
    if (!validation.valid) {
      notify({ type: "warning", title: "Revise os dados", message: "Confira os campos destacados." });
      setErrors(validation.errors);
      setSubmissionError(undefined);
      return;
    }

    setErrors({});
    setSubmissionError(UNAVAILABLE_MESSAGE);
  }

  return (
    <AuthCard
      description="Crie uma nova senha para voltar a acessar a plataforma."
      title="Redefinir senha"
    >
      <p className="mb-5 rounded-control border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning">
        O link não pode ser validado enquanto o serviço de redefinição estiver
        indisponível. Nenhuma senha será enviada.
      </p>
      <form noValidate onSubmit={handleSubmit}>
        <div className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="senha">Nova senha</Label>
            <PasswordInput
              aria-describedby={errors.senha ? "senha-error" : undefined}
              aria-invalid={Boolean(errors.senha)}
              autoComplete="new-password"
              id="senha"
              name="senha"
              className="auth-input min-h-12"
              required
            />
            {errors.senha && (
              <p className="text-sm text-danger" id="senha-error">
                {errors.senha}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirmacao-senha">Confirme a nova senha</Label>
            <PasswordInput
              aria-describedby={
                errors.confirmacaoSenha ? "confirmacao-senha-error" : undefined
              }
              aria-invalid={Boolean(errors.confirmacaoSenha)}
              autoComplete="new-password"
              id="confirmacao-senha"
              name="confirmacaoSenha"
              className="auth-input min-h-12"
              required
            />
            {errors.confirmacaoSenha && (
              <p className="text-sm text-danger" id="confirmacao-senha-error">
                {errors.confirmacaoSenha}
              </p>
            )}
          </div>

          {submissionError && (
            <p
              aria-live="polite"
              className="rounded-control border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning"
              role="alert"
            >
              {submissionError}
            </p>
          )}

          <Button className="auth-submit min-h-12 w-full" type="submit">
            Redefinir senha
          </Button>

          <p className="text-center text-sm text-muted">
            <Link
              className="font-semibold text-[var(--auth-link)] hover:underline"
              href="/login"
            >
              Voltar para login
            </Link>
          </p>
        </div>
      </form>
    </AuthCard>
  );
}
