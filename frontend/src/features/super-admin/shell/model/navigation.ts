import {
  isNavigationItemActive,
  type ApplicationNavigationItem,
} from "../../../../components/application-shell/navigation.ts";

export type NavigationItem = ApplicationNavigationItem;
export { isNavigationItemActive };

export const navigationItems: readonly NavigationItem[] = [
  { label: "Dashboard", icon: "dashboard", href: "/admin/dashboard" },
  { label: "Empresas", icon: "building", href: "/admin/empresas" },
  { label: "Usuários", icon: "users" },
  { label: "Auditoria", icon: "audit" },
  { label: "E-mail", icon: "mail", href: "/admin/email" },
];
