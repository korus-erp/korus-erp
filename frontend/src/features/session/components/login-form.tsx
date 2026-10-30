"use client";

import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "./password-input";
import { destinoDoPerfil } from "../model/session";
import { validateLoginFields, type LoginFieldErrors } from "../model/login";
import { login, LoginError } from "../services/login-service";

const loginErrorMessage = (error: unknown): string => {
  if (error instanceof LoginError && error.kind === "invalid-credentials") {
    return "E-mail ou senha inválidos.";
  }
  if (error instanceof LoginError && error.kind === "invalid-request") {
    return "Confira o e-mail e a senha informados.";
  }
  return "Não foi possível entrar agora. Tente novamente em instantes.";
};

export function LoginForm() {
  const notify = useToast();
  const router = useRouter();
  const pending = useRef(false);
  const [errors, setErrors] = useState<LoginFieldErrors>({});
  const [submissionError, setSubmissionError] = useFeedbackState<string | undefined>(undefined, "error");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;

    const formData = new FormData(event.currentTarget);
    const validation = validateLoginFields(
      formData.get("email"),
      formData.get("senha"),
    );
    if (!validation.valid) {
      notify({ type: "warning", title: "Revise os dados", message: "Confira os campos destacados antes de entrar." });
      setErrors(validation.errors);
      setSubmissionError(undefined);
      return;
    }

    pending.current = true;
    setErrors({});
    setSubmissionError(undefined);
    setSubmitting(true);

    try {
      const identity = await login(validation.credentials);
      notify({ type: "success", title: "Acesso confirmado", message: "Você entrou na plataforma." });
      router.replace(destinoDoPerfil(identity.perfil));
      router.refresh();
    } catch (error) {
      setSubmissionError(loginErrorMessage(error));
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-app-bg px-4 py-10">
      <Card className="w-full max-w-md p-6 sm:p-8">
        <div className="mb-8 flex items-center gap-3">
          <span
            aria-hidden="true"
            className="grid h-10 w-10 place-items-center rounded-control bg-ink text-sm font-black text-white shadow-logo"
          >
            K
          </span>
          <div>
            <p className="font-bold tracking-tight text-ink">Korus</p>
            <p className="text-sm text-muted">Acesso à plataforma</p>
          </div>
        </div>

        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Entre na sua conta
          </h1>
          <p className="mt-2 text-sm text-muted">
            Informe suas credenciais para continuar.
          </p>
        </div>

        <form aria-busy={submitting} noValidate onSubmit={handleSubmit}>
          <div className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="email">E-mail</Label>
              <Input
                aria-describedby={errors.email ? "email-error" : undefined}
                aria-invalid={Boolean(errors.email)}
                autoCapitalize="none"
                autoComplete="email"
                disabled={submitting}
                id="email"
                inputMode="email"
                name="email"
                placeholder="voce@empresa.com.br"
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

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="senha">Senha</Label>
                <Link
                  className="text-sm font-semibold text-primary hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-strong"
                  href="/recuperar-senha"
                >
                  Esqueci minha senha
                </Link>
              </div>
              <PasswordInput
                aria-describedby={errors.senha ? "senha-error" : undefined}
                aria-invalid={Boolean(errors.senha)}
                autoComplete="current-password"
                disabled={submitting}
                id="senha"
                name="senha"
                required
              />
              {errors.senha && (
                <p className="text-sm text-danger" id="senha-error">
                  {errors.senha}
                </p>
              )}
            </div>

            {submissionError && (
              <p
                aria-live="polite"
                className="rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger"
                role="alert"
              >
                {submissionError}
              </p>
            )}

            <Button
              className="w-full"
              loading={submitting}
              type="submit"
            >
              {submitting ? "Entrando..." : "Entrar"}
            </Button>
          </div>
        </form>
      </Card>
    </main>
  );
}
