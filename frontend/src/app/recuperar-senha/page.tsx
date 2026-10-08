import type { Metadata } from "next";

import { PasswordRecoveryForm } from "@/features/session/components/password-recovery-form";

export const metadata: Metadata = {
  title: "Recuperar senha | Korus",
  description: "Recupere o acesso à plataforma Korus",
};

export default function PasswordRecoveryPage() {
  return <PasswordRecoveryForm />;
}
