import type { Metadata } from "next";

import { PasswordRecoveryForm } from "@/features/session/components/password-recovery-form";

export const metadata: Metadata = {
  title: "Recuperar senha | Korus",
  description: "Recupere o acesso à plataforma Korus",
};

export default function PasswordRecoveryPage() {
  const backendUrl =
    process.env.KORUS_PUBLIC_BACKEND_URL ??
    (process.env.NODE_ENV === "production"
      ? undefined
      : "http://127.0.0.1:3333");
  return (
    <PasswordRecoveryForm
      backendUrl={
        process.env.NODE_ENV === "production" &&
        !backendUrl?.startsWith("https://")
          ? undefined
          : backendUrl
      }
    />
  );
}
