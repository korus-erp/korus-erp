import type { ReactNode } from "react";
import { OsFiltrosProvider } from "@/features/empresa/ordens-servico/components/os-filtros-context";

export default function OsLayout({ children }: { children: ReactNode }) {
  return <OsFiltrosProvider>{children}</OsFiltrosProvider>;
}
