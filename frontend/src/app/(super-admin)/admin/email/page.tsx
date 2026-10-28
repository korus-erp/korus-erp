import type { Metadata } from "next";
import { SmtpConfigurationScreen } from "@/features/super-admin/email/components/smtp-configuration-screen";

export const metadata: Metadata = { title: "Configuração de e-mail | Korus Super Admin" };
export default function EmailPage() { return <SmtpConfigurationScreen />; }
