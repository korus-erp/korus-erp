import type { ReactNode } from "react";
import { ApplicationShell } from "@/components/application-shell/application-shell";
import { korusAdminBrand } from "@/config/brand";
import { LogoutButton } from "@/features/session/components/logout-button";
import { navigationItems } from "../model/navigation";

export function SuperAdminShell({
  activeNavigationHref,
  children,
}: {
  activeNavigationHref?: string;
  children: ReactNode;
}) {
  return (
    <ApplicationShell
      activeNavigationHref={activeNavigationHref}
      brand={korusAdminBrand}
      contextLabel="Super Admin"
      headerTitle="Administração da plataforma"
      navigationLabel="Navegação do Super Admin"
      navigationItems={navigationItems}
      profileAction={<LogoutButton />}
      profileInitials="SA"
      profileLabel="Super Admin"
    >
      {children}
    </ApplicationShell>
  );
}
