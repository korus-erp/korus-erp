"use client";

import type { ReactNode } from "react";
import { ApplicationShell } from "@/components/application-shell/application-shell";
import { LoadingState } from "@/components/ui/states";
import { korusBrand } from "@/config/brand";
import { LogoutButton, LogoutProvider } from "@/features/session/components/logout-button";
import type { IdentidadeAutenticada } from "@/features/session/model/session";
import { FilialContextControl } from "./filial-context-control";
import {
  criarContextoEmpresa,
  iniciaisDoPerfil,
  rotuloDoPerfil,
} from "../model/empresa-context";
import { empresaNavigationForPerfil } from "../model/navigation";

export function EmpresaShell({
  children,
  identity,
}: {
  children: ReactNode;
  identity: IdentidadeAutenticada;
}) {
  const contexto = criarContextoEmpresa(identity);

  return (
    <FilialContextControl identity={identity} renderShell={(control, ready, error) => <LogoutProvider><ApplicationShell
      brand={korusBrand}
      contextControl={control}
      headerTitle={contexto.empresaNomeFantasia ?? "Nome fantasia indisponível"}
      navigationLabel="Navegação da empresa"
      navigationItems={empresaNavigationForPerfil(contexto.perfil)}
      profileAction={<LogoutButton />}
      profileInitials={iniciaisDoPerfil(contexto.perfil)}
      profileLabel={rotuloDoPerfil(contexto.perfil)}
      profileName={identity.nome}
      preservedNavigationSearchParams={
        identity.perfil === "ADMINISTRADOR" ? ["filialId"] : []
      }
    >
      {ready ? children : error ? <p role="alert" className="text-sm text-danger">{error}</p> : <LoadingState message="Selecionando contexto de filial…" />}
    </ApplicationShell></LogoutProvider>} />
  );
}
