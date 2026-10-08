import type { Metadata } from "next";

import { NewPasswordForm } from "@/features/session/components/new-password-form";

export const metadata: Metadata = {
  title: "Nova senha | Korus",
  description: "Defina uma nova senha para acessar a plataforma Korus",
};

export default function NewPasswordPage() {
  return <NewPasswordForm />;
}
