import type { Metadata } from "next";
import { ActivationForm } from "@/features/session/components/activation-form";

export const metadata: Metadata = {
  title: "Ativar conta | Korus",
  description: "Defina sua senha para ativar sua conta no Korus",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ActivationPage() {
  const backendUrl =
    process.env.KORUS_PUBLIC_BACKEND_URL ??
    (process.env.NODE_ENV === "production"
      ? undefined
      : "http://127.0.0.1:3333");
  const publicUrl =
    process.env.NODE_ENV === "production" && !backendUrl?.startsWith("https://")
      ? undefined
      : backendUrl;
  return <ActivationForm backendUrl={publicUrl} />;
}
