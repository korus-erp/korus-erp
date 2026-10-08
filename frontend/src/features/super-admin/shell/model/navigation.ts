import type { IconName } from "@/components/ui/icons";

export type NavigationItem = {
  label: string;
  icon: IconName;
  href?: string;
};

export const navigationItems: readonly NavigationItem[] = [
  { label: "Dashboard", icon: "dashboard", href: "/admin/dashboard" },
  { label: "Empresas", icon: "building", href: "/admin/empresas" },
  { label: "Usuários", icon: "users" },
  { label: "Auditoria", icon: "audit" },
];

export function isNavigationItemActive(pathname: string, href?: string): boolean {
  return !!href && (pathname === href || pathname.startsWith(`${href}/`));
}
