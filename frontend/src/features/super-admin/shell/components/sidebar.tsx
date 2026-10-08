"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { korusAdminBrand } from "@/config/brand";
import { Icon } from "@/components/ui/icons";
import {
  isNavigationItemActive,
  navigationItems,
  type NavigationItem,
} from "../model/navigation";

function SidebarItem({
  label,
  icon,
  href,
  collapsed,
  pathname,
  onNavigate,
}: NavigationItem & {
  collapsed: boolean;
  pathname: string;
  onNavigate?: () => void;
}) {
  const active = isNavigationItemActive(pathname, href);
  const itemClassName = `sidebar-item ${
    collapsed ? "sidebar-item-collapsed" : ""
  } ${active ? "sidebar-item-active" : ""}`;
  const content = (
    <>
      <Icon name={icon} className="h-[1.125rem] w-[1.125rem] shrink-0" />
      <span className={collapsed ? "sr-only" : "flex-1"}>
        {label}{collapsed && !href ? " — Em breve" : ""}
      </span>
      {!href && !collapsed && (
        <span className="rounded-full bg-sidebar-hover px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sidebar-muted">
          Em breve
        </span>
      )}
    </>
  );

  if (href) {
    return (
      <Link
        aria-current={active ? "page" : undefined}
        className={itemClassName}
        href={href}
        onClick={onNavigate}
        title={collapsed ? label : undefined}
      >
        {content}
      </Link>
    );
  }

  return (
    <span
      className={`${itemClassName} cursor-not-allowed opacity-55`}
      title={collapsed ? `${label} — Em breve` : undefined}
    >
      {content}
    </span>
  );
}

export function Sidebar({
  activePathname,
  collapsed = false,
  onNavigate,
  onToggle,
}: {
  activePathname?: string;
  collapsed?: boolean;
  onNavigate?: () => void;
  onToggle?: () => void;
}) {
  const pathname = usePathname();
  const navigationPathname = activePathname ?? pathname;

  return (
    <aside className="relative flex h-full w-full flex-col bg-sidebar text-sidebar-ink">
      <div
        className={`flex h-16 shrink-0 items-center border-b border-sidebar-line ${
          collapsed ? "justify-center px-2" : "px-4"
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-ink text-sm font-black text-white shadow-logo">
            {korusAdminBrand.shortName}
          </span>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-base font-bold tracking-tight">
                {korusAdminBrand.name}
              </p>
              <p className="truncate text-[11px] text-sidebar-muted">
                Super Admin
              </p>
            </div>
          )}
        </div>

        {onToggle && (
          <Button
            aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
            className="absolute -right-3 top-[1.125rem] hidden h-7 w-7 rounded-full border-sidebar-line bg-surface text-sidebar-muted shadow-sm hover:bg-subtle hover:text-sidebar-ink lg:inline-flex"
            onClick={onToggle}
            size="icon"
            title={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
            variant="secondary"
          >
            <Icon
              name="chevron"
              className={`h-3.5 w-3.5 transition-transform duration-200 ${
                collapsed ? "" : "rotate-180"
              }`}
            />
          </Button>
        )}
      </div>

      <nav
        aria-label="Navegação do Super Admin"
        className={`flex-1 overflow-x-hidden overflow-y-auto py-6 ${collapsed ? "px-2" : "px-3"}`}
      >
        <ul className="space-y-1">
          {navigationItems.map((item) => (
            <li key={item.label}>
              <SidebarItem
                {...item}
                collapsed={collapsed}
                onNavigate={onNavigate}
                pathname={navigationPathname}
              />
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  );
}
