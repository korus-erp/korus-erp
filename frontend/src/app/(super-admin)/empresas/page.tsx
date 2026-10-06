import type { Metadata } from "next";
import { EmpresasScreen } from "@/features/super-admin/empresas/components/empresas-screen";
import { empresasService } from "@/features/super-admin/empresas/services";

export const metadata: Metadata = {
  title: "Empresas | Korus Super Admin",
};

export default async function EmpresasPage() {
  const initialState = await empresasService.list();

  return <EmpresasScreen initialState={initialState} />;
}
