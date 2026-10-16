import type { Metadata } from "next";
import { EmpresaCreateScreen } from "@/features/super-admin/empresas/components/empresa-create-screen";

export const metadata: Metadata = { title: "Nova empresa | Korus Super Admin" };

export default async function NovaEmpresaPage({ searchParams }: {
  searchParams: Promise<{ retorno?: string | string[] }>;
}) {
  const { retorno } = await searchParams;
  const returnHref = typeof retorno === "string" && retorno.startsWith("/admin/empresas?") ? retorno : "/admin/empresas";
  return <EmpresaCreateScreen returnHref={returnHref} />;
}
