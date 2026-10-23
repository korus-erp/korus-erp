import type { IconName } from "@/components/ui/icons";

export type ApplicationNavigationItem = {
  label: string;
  icon: IconName;
  href?: string;
};

export function isNavigationItemActive(
  pathname: string,
  href?: string,
): boolean {
  return !!href && (pathname === href || pathname.startsWith(`${href}/`));
}
