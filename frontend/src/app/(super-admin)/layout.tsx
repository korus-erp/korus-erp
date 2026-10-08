import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Korus Super Admin",
  description: "Ambiente administrativo interno da plataforma Korus",
};

export default function SuperAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  return children;
}
