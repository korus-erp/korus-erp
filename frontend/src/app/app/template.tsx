import type { ReactNode } from "react";
import { EmpresaShell } from "@/features/empresa/shell/components/empresa-shell";
import { RouteAccess } from "@/features/session/components/route-access";

export default function AppTemplate({ children }: { children: ReactNode }) {
  return (
    <RouteAccess ambiente="empresa" shell={EmpresaShell}>
      {children}
    </RouteAccess>
  );
}
