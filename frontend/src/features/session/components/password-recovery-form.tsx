"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthCard } from "./auth-card";
import {
  validateRecoveryEmail,
  type RecoveryFieldErrors,
} from "../model/password-reset";

const UNAVAILABLE_MESSAGE =
  "A recuperação de senha ainda não está disponível. Nenhuma solicitação foi enviada.";

export function PasswordRecoveryForm() {
  const notify = useToast();
  const [errors, setErrors] = useState<RecoveryFieldErrors>({});
  const [submissionError, setSubmissionError] = useFeedbackState<string | undefined>(undefined, "warning");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const validation = validateRecoveryEmail(
      new FormData(event.currentTarget).get("email"),
    );
    if (!validation.valid) {
      notify({ type: "warning", title: "Revise os dados", message: "Confira o e-mail informado." });
      setErrors(validation.errors);
      setSubmissionError(undefined);
      return;
    }

    setErrors({});
    setSubmissionError(UNAVAILABLE_MESSAGE);
  }

  return (
    <AuthCard
      description="Informe seu e-mail para receber as instruções de redefinição de senha."
      title="Recuperar senha"
    >
      <p className="mb-5 rounded-control border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning">
        O serviço de recuperação ainda não está disponível. Nenhuma solicitação
        será enviada.
      </p>
      <form noValidate onSubmit={handleSubmit}>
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

          <Button className="auth-submit min-h-12 w-full" type="submit">
            Enviar instruções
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
