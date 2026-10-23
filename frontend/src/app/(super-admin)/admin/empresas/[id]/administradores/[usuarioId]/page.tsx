import type { Metadata } from "next";
import { AdministradorDetailScreen } from "@/features/super-admin/administradores/components/administrador-detail-screen";

export const metadata: Metadata = { title: "Detalhe do administrador | Korus Super Admin" };

export default async function AdministradorPage({ params, searchParams }: {
  params: Promise<{ id: string; usuarioId: string }>;
  searchParams: Promise<{ retorno?: string | string[] }>;
}) {
  const [{ id, usuarioId }, { retorno }] = await Promise.all([params, searchParams]);
  const returnHref = typeof retorno === "string" && retorno.startsWith("/admin/empresas?") ? retorno : "/admin/empresas";
  return <AdministradorDetailScreen key={`${id}:${usuarioId}`} empresaId={id} usuarioId={usuarioId} returnHref={returnHref} />;
}
