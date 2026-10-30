"use client";

import { useRouter } from "next/navigation";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { logout } from "../services/logout-service";

export function LogoutButton() {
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

  return (
    <div className="relative">
      <Button
        loading={submitting}
        onClick={handleLogout}
        size="sm"
        variant="ghost"
      >
        {submitting ? "Saindo..." : "Sair"}
      </Button>
      {error && (
        <p
          aria-live="polite"
          className="absolute right-0 top-full z-30 mt-2 w-64 rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-left text-xs text-danger shadow-card"
          role="alert"
        >
          {error}
        </p>
      )}
    </div>
  );
}
