"use client";

import type { ReactNode } from "react";
import { ApplicationShell } from "@/components/application-shell/application-shell";
import { LoadingState } from "@/components/ui/states";
import { useMarcaEmpresa } from "@/features/empresa/white-label/components/marca-empresa";
import { LogoutMenuItem, LogoutProvider } from "@/features/session/components/logout-button";
import type { IdentidadeAutenticada } from "@/features/session/model/session";
import { FilialContextControl } from "./filial-context-control";
import {
  criarContextoEmpresa,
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
  const { marca, onBrandFailure } = useMarcaEmpresa();
  const contexto = criarContextoEmpresa(identity);

  return (
    <FilialContextControl identity={identity} renderShell={(control, ready, error) => <LogoutProvider><ApplicationShell
      brand={marca}
      onBrandFailure={onBrandFailure}
      contextControl={control}
      headerTitle={!marca.colors.primaryForeground ? contexto.empresaNomeFantasia ?? "Nome fantasia indisponível" : marca.name}
      navigationLabel="Navegação da empresa"
      navigationItems={empresaNavigationForPerfil(contexto.perfil, identity.capacidades)}
      profileAction={<LogoutMenuItem />}
      accountHref="/app/minha-conta"
      profileLabel={rotuloDoPerfil(contexto.perfil)}
      profileName={identity.nome}
      preservedNavigationSearchParams={
        identity.perfil === "ADMINISTRADOR" ? ["filialId", "contextoFiliais"] : []
      }
    >
      {ready ? children : error ? <p role="alert" className="text-sm text-danger">{error}</p> : <LoadingState message="Selecionando contexto de filial…" />}
    </ApplicationShell></LogoutProvider>} />
  );
}
