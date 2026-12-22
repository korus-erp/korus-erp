import type { Metadata } from "next";
import type { ReactNode } from "react";
import { RouteAccess } from "@/features/session/components/route-access";
import { EmpresaShell } from "@/features/empresa/shell/components/empresa-shell";
import { MarcaEmpresaProvider } from "@/features/empresa/white-label/components/marca-empresa";
import { getMarcaEmpresa } from "@/features/empresa/white-label/services/publicacao-servidor";

export async function generateMetadata(): Promise<Metadata> {
  const { marca, favicon } = await getMarcaEmpresa();
  return {
    title: `${marca.name} | Ambiente da empresa`,
    description: "Ambiente autenticado da empresa",
    icons: { icon: favicon },
  };
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { marca, empresaId } = await getMarcaEmpresa();
  return <MarcaEmpresaProvider marca={marca} empresaId={empresaId}>
    <RouteAccess ambiente="empresa" shell={EmpresaShell}>{children}</RouteAccess>
  </MarcaEmpresaProvider>;
}
