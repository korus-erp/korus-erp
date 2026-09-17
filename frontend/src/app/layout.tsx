import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SuperAdminShell } from "@/features/super-admin/shell/components/super-admin-shell";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dashboard | Korus Super Admin",
  description: "Painel administrativo interno da plataforma Korus",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        <SuperAdminShell>{children}</SuperAdminShell>
      </body>
    </html>
  );
}
