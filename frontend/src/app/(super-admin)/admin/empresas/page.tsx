import type { Metadata } from "next";
import { RouteAccess } from "@/features/session/components/route-access";
import { EmpresasScreen } from "@/features/super-admin/empresas/components/empresas-screen";
import { readEmpresasQuery } from "@/features/super-admin/empresas/model/empresa-list-item";

export const metadata: Metadata = {
  title: "Empresas | Korus Super Admin",
};

export default async function EmpresasPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const params = new URLSearchParams();
  for (const key of ["busca", "cnpj", "status", "pagina", "limite"]) {
    const value = raw[key];
    if (typeof value === "string") params.set(key, value);
  }
  return (
    <RouteAccess ambiente="super-admin">
      <EmpresasScreen
        key={params.toString()}
        initialQuery={readEmpresasQuery(params)}
      />
    </RouteAccess>
  );
}
