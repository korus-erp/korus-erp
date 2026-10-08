import { RouteAccess } from "@/features/session/components/route-access";
import { DashboardScreen } from "@/features/super-admin/dashboard/components/dashboard-screen";

export default function DashboardPage() {
  return <RouteAccess ambiente="super-admin"><DashboardScreen /></RouteAccess>;
}
