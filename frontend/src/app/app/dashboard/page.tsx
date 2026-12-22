import type { Metadata } from "next";
import { EmpresaDashboardScreen } from "@/features/empresa/dashboard/components/empresa-dashboard-screen";
import { RouteAccess } from "@/features/session/components/route-access";
import { autorizaAmbiente } from "@/features/session/model/session";
import { getServerSession } from "@/features/session/services/server-session";
import { criarContextoEmpresa } from "@/features/empresa/shell/model/empresa-context";

export const metadata: Metadata = {
  title: "Dashboard | Korus",
};

export default async function AppDashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getServerSession();
  const params = await searchParams;
  const contexto = session.status === "authenticated" &&
    autorizaAmbiente(session.identity.perfil, "empresa")
    ? criarContextoEmpresa(session.identity, typeof params.filialId === "string" ? params.filialId : "")
    : null;

  return (
    <RouteAccess ambiente="empresa">
      {contexto && session.status === "authenticated" && <EmpresaDashboardScreen capacidades={session.identity.capacidades ?? []} key={contexto.filial.status === "selecionada" ? contexto.filial.filialId : "consolidado"} contexto={contexto} />}
    </RouteAccess>
  );
}
