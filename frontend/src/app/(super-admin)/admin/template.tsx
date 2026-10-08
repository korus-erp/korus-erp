import type { ReactNode } from "react";
import { RouteAccess } from "@/features/session/components/route-access";
import { SuperAdminShell } from "@/features/super-admin/shell/components/super-admin-shell";

export default function AdminTemplate({ children }: { children: ReactNode }) {
  return <RouteAccess ambiente="super-admin" shell={SuperAdminShell}>{children}</RouteAccess>;
}
