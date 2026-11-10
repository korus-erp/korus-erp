"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import {
  requestPasswordReset,
  passwordResetErrorMessage,
  PasswordResetError,
} from "../services/password-reset-service";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthCard } from "./auth-card";
import {
  validateRecoveryEmail,
  type RecoveryFieldErrors,
} from "../model/password-reset";

export function PasswordRecoveryForm({
  backendUrl,
}: {
  backendUrl: string | undefined;
}) {
  const notify = useToast();
  const [errors, setErrors] = useState<RecoveryFieldErrors>({});
  const [submissionError, setSubmissionError] = useFeedbackState<
    string | undefined
  >(undefined, "warning");
  const pending = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [received, setReceived] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || received) return;

    const validation = validateRecoveryEmail(
      new FormData(event.currentTarget).get("email"),
    );
    if (!validation.valid) {
      notify({
        type: "warning",
        title: "Revise os dados",
        message: "Confira o e-mail informado.",
      });
      setErrors(validation.errors);
      setSubmissionError(undefined);
      return;
    }

    setErrors({});
    setSubmissionError(undefined);
    pending.current = true;
    setSubmitting(true);
    try {
      await requestPasswordReset(validation.email, backendUrl);
      setReceived(true);
      notify({
        type: "info",
        title: "Solicitação recebida",
        message:
          "Se a conta estiver apta, você receberá instruções por e-mail.",
      });
    } catch (error) {
      setSubmissionError(
        error instanceof PasswordResetError && error.kind === "invalid"
          ? "Informe um e-mail válido."
          : passwordResetErrorMessage(error),
      );
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  return (
    <AuthCard
      description="Informe seu e-mail para receber as instruções de redefinição de senha."
      title="Recuperar senha"
    >
      {received ? (
        <p role="status">
          Se a conta estiver apta, você receberá instruções por e-mail. Confira
          também a pasta de spam.{" "}
          <Link href="/login" className="font-semibold underline">
            Voltar para login
          </Link>
        </p>
      ) : (
        <form noValidate onSubmit={handleSubmit} aria-busy={submitting}>
          <div className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="email">E-mail</Label>
              <Input
                aria-describedby={errors.email ? "email-error" : undefined}
                aria-invalid={Boolean(errors.email)}
                autoCapitalize="none"
                autoComplete="email"
                id="email"
                inputMode="email"
                name="email"
                placeholder="seuemail@empresa.com.br"
                className="auth-input min-h-12"
                required
                spellCheck={false}
                type="email"
              />
              {errors.email && (
                <p className="text-sm text-danger" id="email-error">
                  {errors.email}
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

            <Button
              className="auth-submit min-h-12 w-full"
              type="submit"
              disabled={submitting}
            >
              {submitting ? "Enviando..." : "Enviar instruções"}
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
      )}
    </AuthCard>
  );
}
