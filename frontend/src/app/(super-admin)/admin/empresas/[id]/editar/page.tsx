import type { Metadata } from "next";
import { EmpresaDetailScreen } from "@/features/super-admin/empresas/components/empresa-detail-screen";

export const metadata: Metadata = { title: "Editar empresa | Korus Super Admin" };

export default async function EditarEmpresaPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ retorno?: string | string[] }>;
}) {
  const [{ id }, { retorno }] = await Promise.all([params, searchParams]);
  const returnHref = typeof retorno === "string" && retorno.startsWith("/admin/empresas?") ? retorno : "/admin/empresas";
  return <EmpresaDetailScreen key={id} id={id} editing returnHref={returnHref} />;
}
