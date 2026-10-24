import type { ReactNode } from "react";
import { RouteAccess } from "@/features/session/components/route-access";

export default function AppTemplate({ children }: { children: ReactNode }) {
  return (
    <RouteAccess ambiente="empresa">
      {children}
    </RouteAccess>
  );
}
