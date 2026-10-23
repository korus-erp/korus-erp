import type { Metadata } from "next";
import { RouteAccess } from "@/features/session/components/route-access";
import { DashboardScreen } from "@/features/super-admin/dashboard/components/dashboard-screen";
import { exigirIndicadores } from "@/features/super-admin/dashboard/model/dashboard-data";
import { dashboardService } from "@/features/super-admin/dashboard/services";

export const metadata: Metadata = {
  title: "Dashboard | Korus Super Admin",
};

async function DashboardContent() {
  const data = await dashboardService.getData();
  return <DashboardScreen data={exigirIndicadores(data)} />;
}

export default function DashboardPage() {
  return (
    <RouteAccess ambiente="super-admin">
      <DashboardContent />
    </RouteAccess>
  );
}
