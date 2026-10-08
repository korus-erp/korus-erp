import type { Metadata } from "next";
import { EmpresaDashboardScreen } from "@/features/empresa/dashboard/components/empresa-dashboard-screen";
import { RouteAccess } from "@/features/session/components/route-access";

export const metadata: Metadata = {
  title: "Ambiente da empresa | Korus",
};

export default function AppDashboardPage() {
  return (
    <RouteAccess ambiente="empresa">
      <EmpresaDashboardScreen />
    </RouteAccess>
  );
}
