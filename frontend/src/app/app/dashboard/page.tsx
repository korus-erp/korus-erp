import type { Metadata } from "next";
import { EmpresaDashboardScreen } from "@/features/empresa/dashboard/components/empresa-dashboard-screen";
import { RouteAccess } from "@/features/session/components/route-access";
import { autorizaAmbiente } from "@/features/session/model/session";
import { getServerSession } from "@/features/session/services/server-session";
import { criarContextoEmpresa } from "@/features/empresa/shell/model/empresa-context";

export const metadata: Metadata = {
  title: "Ambiente da empresa | Korus",
};

export default async function AppDashboardPage() {
  const session = await getServerSession();
  const contexto = session.status === "authenticated" &&
    autorizaAmbiente(session.identity.perfil, "empresa")
    ? criarContextoEmpresa(session.identity)
    : null;

  return (
    <RouteAccess ambiente="empresa">
      {contexto && <EmpresaDashboardScreen contexto={contexto} />}
    </RouteAccess>
  );
}
