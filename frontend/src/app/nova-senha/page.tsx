import type { Metadata } from "next";

import { NewPasswordForm } from "@/features/session/components/new-password-form";

export const metadata: Metadata = {
  title: "Nova senha | Korus",
  description: "Defina uma nova senha para acessar a plataforma Korus",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function NewPasswordPage() {
  const backendUrl =
    process.env.KORUS_PUBLIC_BACKEND_URL ??
    (process.env.NODE_ENV === "production"
      ? undefined
      : "http://127.0.0.1:3333");
  return (
    <NewPasswordForm
      backendUrl={
        process.env.NODE_ENV === "production" &&
        !backendUrl?.startsWith("https://")
          ? undefined
          : backendUrl
      }
    />
  );
}
