import type { Metadata } from "next";
import type { ReactNode } from "react";
import { RouteAccess } from "@/features/session/components/route-access";
import { EmpresaShell } from "@/features/empresa/shell/components/empresa-shell";
import { MarcaEmpresaProvider } from "@/features/empresa/white-label/components/marca-empresa";
import { metadadosMarcaEmpresa } from "@/features/empresa/white-label/model/publicacao";
import { getMarcaEmpresa } from "@/features/empresa/white-label/services/publicacao-servidor";

export async function generateMetadata(): Promise<Metadata> {
  const { marca, favicon } = await getMarcaEmpresa();
  const metadados = metadadosMarcaEmpresa(marca, favicon);
  return {
    title: metadados.title,
    description: "Ambiente autenticado da empresa",
    icons: { icon: [] },
  };
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { marca, empresaId, favicon } = await getMarcaEmpresa();
  return <MarcaEmpresaProvider marca={marca} empresaId={empresaId} metadados={metadadosMarcaEmpresa(marca, favicon)}>
    <RouteAccess ambiente="empresa" shell={EmpresaShell}>{children}</RouteAccess>
  </MarcaEmpresaProvider>;
}
