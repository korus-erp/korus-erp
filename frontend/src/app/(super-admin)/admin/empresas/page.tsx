import type { Metadata } from "next";
import { RouteAccess } from "@/features/session/components/route-access";
import { EmpresasScreen } from "@/features/super-admin/empresas/components/empresas-screen";
import { empresasService } from "@/features/super-admin/empresas/services";

export const metadata: Metadata = {
  title: "Empresas | Korus Super Admin",
};

async function EmpresasContent() {
  const initialState = await empresasService.list();
  return <EmpresasScreen initialState={initialState} />;
}

export default function EmpresasPage() {
  return <RouteAccess ambiente="super-admin"><EmpresasContent /></RouteAccess>;
}
