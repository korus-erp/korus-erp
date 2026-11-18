import type { ReactNode } from "react";
import { ApplicationShell } from "@/components/application-shell/application-shell";
import { korusAdminBrand } from "@/config/brand";
import { LogoutButton, LogoutProvider } from "@/features/session/components/logout-button";
import { navigationItems } from "../model/navigation";
import type { IdentidadeAutenticada } from "@/features/session/model/session";

export function SuperAdminShell({
  activeNavigationHref,
  children,
  identity,
}: {
  activeNavigationHref?: string;
  children: ReactNode;
  identity: IdentidadeAutenticada;
}) {
  return (
    <LogoutProvider><ApplicationShell
      activeNavigationHref={activeNavigationHref}
      brand={korusAdminBrand}
      headerTitle="Administração da plataforma"
      navigationLabel="Navegação do Super Admin"
      navigationItems={navigationItems}
      profileAction={<LogoutButton />}
      profileInitials="SA"
      profileLabel="Super Admin"
      profileName={identity.nome}
    >
      {children}
    </ApplicationShell></LogoutProvider>
  );
}
