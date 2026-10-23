import type { Metadata } from "next";
import type { ReactNode } from "react";
import { RouteAccess } from "@/features/session/components/route-access";

export const metadata: Metadata = {
  title: "Korus | Ambiente da empresa",
  description: "Ambiente autenticado da empresa no Korus",
};

export default function AppLayout({ children }: { children: ReactNode }) {
  return <RouteAccess ambiente="empresa">{children}</RouteAccess>;
}
