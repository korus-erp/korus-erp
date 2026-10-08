import type { Metadata } from "next";
import { LoginForm } from "@/features/session/components/login-form";

export const metadata: Metadata = {
  title: "Entrar | Korus",
  description: "Acesse sua conta na plataforma Korus",
};

export default function LoginPage() {
  return <LoginForm />;
}
