"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import {
  activationTokenFromFragment,
  validateActivationPassword,
} from "../model/activation";
import {
  resetPassword,
  passwordResetErrorMessage,
} from "../services/password-reset-service";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { AuthCard } from "./auth-card";
import { PasswordInput } from "./password-input";
import { type NewPasswordFieldErrors } from "../model/password-reset";

function subscribe(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}
const fragment = () => window.location.hash;
const serverFragment = () => null;

export function NewPasswordForm({
  backendUrl,
}: {
  backendUrl: string | undefined;
}) {
  const notify = useToast();
  const [errors, setErrors] = useState<NewPasswordFieldErrors>({});
  const [submissionError, setSubmissionError] = useFeedbackState<
    string | undefined
  >(undefined, "warning");
  const currentFragment = useSyncExternalStore(
    subscribe,
    fragment,
    serverFragment,
  );
  const token =
    currentFragment === null
      ? undefined
      : activationTokenFromFragment(currentFragment);
  const pending = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [complete, setComplete] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || complete || !token) return;
    const form = event.currentTarget;

    const formData = new FormData(event.currentTarget);
    const validation = validateActivationPassword(
      formData.get("senha"),
      formData.get("confirmacaoSenha"),
    );
    if (!validation.valid) {
      notify({
        type: "warning",
        title: "Revise os dados",
        message: "Confira os campos destacados.",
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
      await resetPassword(token, String(formData.get("senha")), backendUrl);
      form.reset();
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname,
      );
      setComplete(true);
      notify({
        type: "success",
        title: "Senha redefinida",
        message: "Entre com sua nova senha.",
      });
    } catch (error) {
      setSubmissionError(passwordResetErrorMessage(error));
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  return (
    <AuthCard
      description="Crie uma nova senha para voltar a acessar a plataforma."
      title="Redefinir senha"
    >
      {complete ? (
        <p role="status">
          Senha redefinida. Entre com sua nova senha.{" "}
          <Link href="/login" className="font-semibold underline">
            Ir para o login
          </Link>
        </p>
      ) : currentFragment === null ? (
        <p role="status">Carregando...</p>
      ) : !token ? (
        <p role="alert">
          Abra o link completo recebido por e-mail ou{" "}
          <Link className="font-semibold underline" href="/recuperar-senha">
            solicite um novo link
          </Link>
          .
        </p>
      ) : (
        <form noValidate onSubmit={handleSubmit} aria-busy={submitting}>
          <div className="space-y-5">
            <p className="text-sm text-muted">
              Use de 8 a 36 caracteres, incluindo letras e números. O link será
              validado ao confirmar.
            </p>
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
                  errors.confirmacaoSenha
                    ? "confirmacao-senha-error"
                    : undefined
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

            <Button
              className="auth-submit min-h-12 w-full"
              type="submit"
              disabled={submitting}
            >
              {submitting ? "Redefinindo..." : "Redefinir senha"}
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
