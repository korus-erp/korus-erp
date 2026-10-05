import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SuperAdminShell } from "@/features/super-admin/shell/components/super-admin-shell";

export const metadata: Metadata = {
  title: "Korus Super Admin",
  description: "Ambiente administrativo interno da plataforma Korus",
};

export default function SuperAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  return <SuperAdminShell>{children}</SuperAdminShell>;
}
