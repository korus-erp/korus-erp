import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DashboardScreen } from "@/features/super-admin/dashboard/components/dashboard-screen";
import { dashboardService } from "@/features/super-admin/dashboard/services";
import { SuperAdminShell } from "@/features/super-admin/shell/components/super-admin-shell";
import { assertDevelopmentPreview } from "@/features/super-admin/shell/model/dev-preview";

export const metadata: Metadata = {
  title: "Preview do Application Shell | Korus",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function SuperAdminShellPreviewPage() {
  assertDevelopmentPreview(process.env.NODE_ENV, notFound);
  const data = await dashboardService.getIllustrativeData();

  return (
    <SuperAdminShell activeNavigationHref="/admin/dashboard">
      <DashboardScreen data={data} />
    </SuperAdminShell>
  );
}
