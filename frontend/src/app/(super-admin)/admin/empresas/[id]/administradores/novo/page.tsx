import type { Metadata } from "next";
import { AdministradorCreateScreen } from "@/features/super-admin/administradores/components/administrador-create-screen";

export const metadata: Metadata = { title: "Novo administrador | Korus Super Admin" };

export default async function NovoAdministradorPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ retorno?: string | string[] }>;
}) {
  const [{ id }, { retorno }] = await Promise.all([params, searchParams]);
  const returnHref = typeof retorno === "string" && retorno.startsWith("/admin/empresas?") ? retorno : "/admin/empresas";
  return <AdministradorCreateScreen key={id} empresaId={id} returnHref={returnHref} />;
}
