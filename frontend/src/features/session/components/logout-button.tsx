"use client";

import { useRouter } from "next/navigation";

import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { logout } from "../services/logout-service";

const LogoutContext = createContext<ReturnType<typeof useLogoutAction> | null>(null);

function useLogoutAction() {
  const router = useRouter();
  const pending = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();

  async function handleLogout() {
    if (pending.current) return;

    pending.current = true;
    setSubmitting(true);
    setError(undefined);

    try {
      await logout();
      router.replace("/login");
      router.refresh();
    } catch {
      setError("Não foi possível sair agora. Verifique sua conexão e tente novamente.");
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  return { submitting, error, handleLogout };
}

export function LogoutProvider({ children }: { children: ReactNode }) {
  const action = useLogoutAction();
  return <LogoutContext.Provider value={action}>{children}</LogoutContext.Provider>;
}

export function LogoutButton() {
  const standaloneAction = useLogoutAction();
  const action = useContext(LogoutContext) ?? standaloneAction;
  const { submitting, error, handleLogout } = action;
  return (
    <div className="relative flex flex-col-reverse lg:block">
      <Button
        loading={submitting}
        onClick={handleLogout}
        size="sm"
        variant="ghost"
        className="w-full justify-start lg:w-auto lg:justify-center"
      >
        {submitting ? "Saindo..." : "Sair"}
      </Button>
      {error && (
        <p
          aria-live="polite"
          className="mb-2 w-full rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-left text-xs text-danger shadow-card lg:absolute lg:right-0 lg:top-full lg:z-30 lg:mb-0 lg:mt-2 lg:w-64"
          role="alert"
        >
          {error}
        </p>
      )}
    </div>
  );
}
