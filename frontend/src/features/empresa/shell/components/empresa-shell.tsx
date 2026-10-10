import type { ReactNode } from "react";
import { ApplicationShell } from "@/components/application-shell/application-shell";
import { korusBrand } from "@/config/brand";
import { LogoutButton } from "@/features/session/components/logout-button";
import type { IdentidadeAutenticada } from "@/features/session/model/session";
import {
  criarContextoEmpresa,
  iniciaisDoPerfil,
  rotuloDoContextoFilial,
  rotuloDoPerfil,
} from "../model/empresa-context";
import { empresaNavigationItems } from "../model/navigation";

export function EmpresaShell({
  children,
  identity,
}: {
  children: ReactNode;
  identity: IdentidadeAutenticada;
}) {
  const contexto = criarContextoEmpresa(identity);

  return (
    <ApplicationShell
      brand={korusBrand}
      contextLabel="Ambiente da empresa"
      contextStatus={rotuloDoContextoFilial(contexto.filial)}
      headerTitle={`Empresa: ${contexto.empresaId}`}
      navigationLabel="Navegação da empresa"
      navigationItems={empresaNavigationItems}
      profileAction={<LogoutButton />}
      profileInitials={iniciaisDoPerfil(contexto.perfil)}
      profileLabel={rotuloDoPerfil(contexto.perfil)}
    >
      {children}
    </ApplicationShell>
  );
}
