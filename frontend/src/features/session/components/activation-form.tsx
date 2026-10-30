"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { AuthCard } from "./auth-card";
import { PasswordInput } from "./password-input";
import {
  activationTokenFromFragment,
  validateActivationPassword,
} from "../model/activation";
import type { NewPasswordFieldErrors } from "../model/password-reset";
import { useInvitationCheck } from "../hooks/use-invitation-check";
import {
  activateAccount,
  ActivationError,
} from "../services/activation-service";

function subscribeToFragment(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}
const currentFragment = () => window.location.hash;
const serverFragment = () => null;
const linkClass =
  "font-semibold text-primary hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-strong";

function activationErrorMessage(error: unknown) {
  if (error instanceof ActivationError && error.kind === "invalid-invite") {
    return "Este convite é inválido, expirou ou já foi utilizado. Se já ativou sua conta, entre com sua senha; caso contrário, solicite um novo convite ao responsável.";
  }
  if (error instanceof ActivationError && error.kind === "rate-limited") {
    return "Você fez muitas tentativas. Aguarde um minuto antes de tentar novamente.";
  }
  return "Não foi possível confirmar a ativação agora. Tente novamente em instantes. Se já ativou sua conta, entre com a senha que definiu.";
}

export function ActivationForm({
  backendUrl,
}: {
  backendUrl: string | undefined;
}) {
  const notify = useToast();
  const fragment = useSyncExternalStore(
    subscribeToFragment,
    currentFragment,
    serverFragment,
  );
  const token =
    fragment === null ? undefined : activationTokenFromFragment(fragment);
  const pending = useRef(false);
  const invitation = useInvitationCheck(token, backendUrl);
  const [rejectedToken, setRejectedToken] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [active, setActive] = useState(false);
  const [errors, setErrors] = useState<NewPasswordFieldErrors>({});
  const [submissionError, setSubmissionError] = useFeedbackState<string | undefined>(undefined, "error");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      pending.current ||
      !token ||
      active ||
      invitation.status !== "valid" ||
      rejectedToken === token
    )
      return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const validation = validateActivationPassword(
      data.get("senha"),
      data.get("confirmacaoSenha"),
    );
    if (!validation.valid) {
      notify({ type: "warning", title: "Revise os dados", message: "Confira os campos destacados." });
      setErrors(validation.errors);
      setSubmissionError(undefined);
      return;
    }
    pending.current = true;
    setSubmitting(true);
    setErrors({});
    setSubmissionError(undefined);
    try {
      await activateAccount(token, String(data.get("senha")), backendUrl);
      form.reset();
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname,
      );
      setActive(true);
      notify({ type: "success", title: "Conta ativada", message: "Sua senha foi definida. Agora você pode entrar." });
    } catch (error) {
      setSubmissionError(activationErrorMessage(error));
      if (error instanceof ActivationError && error.kind === "invalid-invite")
        setRejectedToken(token);
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  return (
    <AuthCard
      title={active ? "Conta ativada" : "Ative sua conta"}
      description={
        active
          ? "Sua senha foi definida. Agora você pode acessar a plataforma."
          : "Defina uma senha para começar a usar o Korus."
      }
    >
      {active ? (
        <div className="space-y-5">
          <p
            className="rounded-control border border-success/30 bg-success-soft px-3 py-2 text-sm text-success"
            role="status"
          >
            Sua conta foi ativada com sucesso. Entre usando o e-mail que recebeu
            o convite e a senha que acabou de definir.
          </p>
          <p className="text-center">
            <Link className={linkClass} href="/login">
              Ir para o login
            </Link>
          </p>
        </div>
      ) : fragment === null || invitation.status === "checking" ? (
        <p className="text-sm text-muted" role="status">
          Verificando convite...
        </p>
      ) : !token ? (
        <div className="space-y-5">
          <p
            className="rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger"
            role="alert"
          >
            Abra o link completo recebido por e-mail para ativar sua conta. Se
            não tiver um convite válido, solicite um novo ao responsável.
          </p>
          <p className="text-center">
            <Link className={linkClass} href="/login">
              Voltar para o login
            </Link>
          </p>
        </div>
      ) : invitation.status !== "valid" || rejectedToken === token ? (
        <div className="space-y-5">
          <p
            className="rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger"
            role="alert"
          >
            {activationErrorMessage(
              new ActivationError(
                rejectedToken === token ||
                  invitation.status === "invalid-invite"
                  ? "invalid-invite"
                  : invitation.status === "rate-limited"
                    ? "rate-limited"
                    : "unavailable",
              ),
            )}
          </p>
          {rejectedToken !== token &&
            invitation.status !== "invalid-invite" && (
              <Button className="w-full" onClick={invitation.retry}>
                Verificar novamente
              </Button>
            )}
          <p className="text-center">
            <Link className={linkClass} href="/login">
              Ir para o login
            </Link>
          </p>
        </div>
      ) : (
        <form aria-busy={submitting} noValidate onSubmit={handleSubmit}>
          <div className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="senha">Senha</Label>
              <PasswordInput
                id="senha"
                name="senha"
                autoComplete="new-password"
                required
                disabled={submitting}
                minLength={8}
                maxLength={36}
                aria-invalid={Boolean(errors.senha)}
                aria-describedby={
                  errors.senha ? "senha-help senha-error" : "senha-help"
                }
              />
              <p id="senha-help" className="text-sm text-muted">
                Use de 8 a 36 caracteres, incluindo letras e números.
              </p>
              {errors.senha && (
                <p id="senha-error" className="text-sm text-danger">
                  {errors.senha}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmacao-senha">Confirme a senha</Label>
              <PasswordInput
                id="confirmacao-senha"
                name="confirmacaoSenha"
                autoComplete="new-password"
                required
                disabled={submitting}
                maxLength={36}
                aria-invalid={Boolean(errors.confirmacaoSenha)}
                aria-describedby={
                  errors.confirmacaoSenha
                    ? "confirmacao-senha-error"
                    : undefined
                }
              />
              {errors.confirmacaoSenha && (
                <p id="confirmacao-senha-error" className="text-sm text-danger">
                  {errors.confirmacaoSenha}
                </p>
              )}
            </div>
            {submissionError && (
              <p
                role="alert"
                aria-live="polite"
                className="rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger"
              >
                {submissionError}
              </p>
            )}
            <Button type="submit" className="w-full" loading={submitting}>
              {submitting ? "Ativando..." : "Ativar conta"}
            </Button>
            <p className="text-center text-sm text-muted">
              <Link className={linkClass} href="/login">
                Já ativei minha conta
              </Link>
            </p>
          </div>
        </form>
      )}
    </AuthCard>
  );
}
