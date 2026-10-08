import type { ReactNode } from "react";
import { RouteAccess } from "@/features/session/components/route-access";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <RouteAccess ambiente="super-admin">{children}</RouteAccess>;
}
