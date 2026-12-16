"use client";

import { useRouter } from "next/navigation";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthLayout } from "./auth-layout";
import { PasswordInput } from "./password-input";
import { destinoDoPerfil } from "../model/session";
import { validateLoginFields, type LoginFieldErrors } from "../model/login";
import { login, LoginError } from "../services/login-service";

const loginErrorMessage = (error: unknown): string => {
  if (error instanceof LoginError && error.kind === "rate-limited") {
    return "Muitas tentativas de acesso. Tente novamente mais tarde.";
  }
  if (error instanceof LoginError && error.kind === "invalid-credentials") {
    return "E-mail ou senha inválidos.";
  }
  if (error instanceof LoginError && error.kind === "invalid-request") {
    return "Confira o e-mail e a senha informados.";
  }
  return "Não foi possível entrar agora. Tente novamente em instantes.";
};

export function LoginForm() {
  const router = useRouter();
  const pending = useRef(false);
  const [errors, setErrors] = useState<LoginFieldErrors>({});
  const [submissionError, setSubmissionError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [retryUntil, setRetryUntil] = useState(0);
  const [remaining, setRemaining] = useState(0);
  useEffect(() => {
    if (!retryUntil) return;
    const update = () => setRemaining(Math.max(0, Math.ceil((retryUntil - Date.now()) / 1000)));
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [retryUntil]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || Date.now() < retryUntil) return;

    const formData = new FormData(event.currentTarget);
    const validation = validateLoginFields(
      formData.get("email"),
      formData.get("senha"),
    );
    if (!validation.valid) {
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
      router.replace(destinoDoPerfil(identity.perfil));
      router.refresh();
    } catch (error) {
      setSubmissionError(loginErrorMessage(error));
      if (error instanceof LoginError && error.kind === "rate-limited" && error.retryAfter) {
        setRetryUntil(Date.now() + error.retryAfter * 1000);
        setRemaining(error.retryAfter);
      }
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
        <div className="mb-10">
          <p className="mb-4 text-xs font-bold uppercase tracking-[0.2em] text-[var(--auth-eyebrow)]">Acesse sua conta</p>
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--auth-dark)] sm:text-4xl">
            Bem-vindo de volta.
          </h1>
          <p className="mt-3 text-sm leading-6 text-[var(--auth-muted)]">
            Entre com suas credenciais para acessar o Korus.
          </p>
        </div>

        <form aria-busy={submitting} noValidate onSubmit={handleSubmit}>
          <div className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="email">E-mail</Label>
              <div className="relative">
                <Icon aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--auth-muted)]" name="mail" />
                <Input
                  aria-describedby={errors.email ? "email-error" : undefined}
                  aria-invalid={Boolean(errors.email)}
                  autoCapitalize="none"
                  autoComplete="email"
                  className="auth-input min-h-12 pl-11"
                  disabled={submitting}
                  id="email"
                  inputMode="email"
                  name="email"
                  placeholder="seuemail@empresa.com.br"
                  required
                  spellCheck={false}
                  type="email"
                />
              </div>
              {errors.email && (
                <p className="text-sm text-danger" id="email-error">
                  {errors.email}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="senha">Senha</Label>
              <PasswordInput
                aria-describedby={errors.senha ? "senha-error" : undefined}
                aria-invalid={Boolean(errors.senha)}
                autoComplete="current-password"
                className="auth-input min-h-12"
                disabled={submitting}
                id="senha"
                name="senha"
                placeholder="Digite sua senha"
                required
              />
              {errors.senha && (
                <p className="text-sm text-danger" id="senha-error">
                  {errors.senha}
                </p>
              )}
            </div>

            <div className="flex justify-end">
              <Link
                className="text-sm font-semibold text-[var(--auth-link)] hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--auth-link)]"
                href="/recuperar-senha"
              >
                Esqueceu sua senha?
              </Link>
            </div>

            {submissionError && (
              <p
                aria-live="polite"
                className="rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger"
                role="alert"
              >
                {submissionError}
                {remaining > 0 && <span className="mt-1 block">Tente novamente em {remaining} segundos.</span>}
              </p>
            )}

            <Button
              className="auth-submit min-h-12 w-full text-sm"
              loading={submitting}
              disabled={remaining > 0}
              type="submit"
            >
              {submitting ? "Entrando..." : "Entrar na plataforma"}
            </Button>
          </div>
        </form>
    </AuthLayout>
  );
}
