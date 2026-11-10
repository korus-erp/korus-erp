export type ApplicationNavigationIcon =
  | "audit"
  | "building"
  | "dashboard"
  | "layers"
  | "mail"
  | "package"
  | "tag"
  | "users";

export type ApplicationNavigationItem = {
  label: string;
  icon: ApplicationNavigationIcon;
  href?: string;
  items?: readonly ApplicationNavigationItem[];
};

export function isNavigationItemActive(
  pathname: string,
  href?: string,
): boolean {
  if (!href) return false;
  const hrefPathname = href.split(/[?#]/, 1)[0] ?? href;
  return pathname === hrefPathname || pathname.startsWith(`${hrefPathname}/`);
}

export function preserveNavigationSearchParams(
  href: string,
  current: URLSearchParams,
  names: readonly string[],
): string {
  const destination = new URL(href, "http://korus.local");
  for (const name of names) {
    const value = current.get(name);
    if (value) destination.searchParams.set(name, value);
  }
  return `${destination.pathname}${destination.search}${destination.hash}`;
}
