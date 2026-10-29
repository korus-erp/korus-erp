import type { ReactNode } from "react";
import { ApplicationShell } from "@/components/application-shell/application-shell";
import { korusBrand } from "@/config/brand";
import { LogoutButton } from "@/features/session/components/logout-button";
import type { IdentidadeAutenticada } from "@/features/session/model/session";
import { FilialContextControl } from "./filial-context-control";
import {
  criarContextoEmpresa,
  iniciaisDoPerfil,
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
      contextControl={<FilialContextControl identity={identity} />}
      headerTitle={contexto.empresaNomeFantasia ?? "Nome fantasia indisponível"}
      navigationLabel="Navegação da empresa"
      navigationItems={empresaNavigationItems}
      profileAction={<LogoutButton />}
      profileInitials={iniciaisDoPerfil(contexto.perfil)}
      profileLabel={rotuloDoPerfil(contexto.perfil)}
      preservedNavigationSearchParams={
        identity.perfil === "ADMINISTRADOR" ? ["filialId"] : []
      }
    >
      {children}
    </ApplicationShell>
  );
}
