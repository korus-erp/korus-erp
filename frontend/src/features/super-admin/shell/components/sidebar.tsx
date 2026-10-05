"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { korusAdminBrand } from "@/config/brand";
import { Icon, type IconName } from "@/components/ui/icons";

type NavigationItem = {
  label: string;
  icon: IconName;
  href?: string;
};

const navigationGroups: Array<{
  label: string;
  items: NavigationItem[];
}> = [
  {
    label: "Visão geral",
    items: [{ label: "Dashboard", icon: "dashboard", href: "/dashboard" }],
  },
  {
    label: "Gestão",
    items: [
      { label: "Empresas", icon: "building" },
      { label: "Usuários", icon: "users" },
      { label: "Logs de auditoria", icon: "audit" },
    ],
  },
];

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
  const active = href
    ? pathname === href || pathname.startsWith(`${href}/`)
    : false;
  const itemClassName = `sidebar-item ${
    collapsed ? "sidebar-item-collapsed" : ""
  } ${active ? "sidebar-item-active" : ""}`;
  const content = (
    <>
      <Icon name={icon} className="h-[1.125rem] w-[1.125rem] shrink-0" />
      {!collapsed && <span className="flex-1">{label}</span>}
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
        aria-label={collapsed ? label : undefined}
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
    <button
      aria-disabled="true"
      aria-label={collapsed ? `${label} — Em breve` : undefined}
      className={`${itemClassName} cursor-not-allowed opacity-55`}
      disabled
      title={collapsed ? `${label} — Em breve` : undefined}
      type="button"
    >
      {content}
    </button>
  );
}

export function Sidebar({
  collapsed = false,
  onNavigate,
  onToggle,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
  onToggle?: () => void;
}) {
  const pathname = usePathname();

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
          <button
            aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
            className="absolute -right-3 top-[1.125rem] hidden h-7 w-7 items-center justify-center rounded-full border border-sidebar-line bg-surface text-sidebar-muted shadow-sm transition-colors hover:bg-subtle hover:text-sidebar-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:inline-flex"
            onClick={onToggle}
            title={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
            type="button"
          >
            <Icon
              name="chevron"
              className={`h-3.5 w-3.5 transition-transform duration-200 ${
                collapsed ? "" : "rotate-180"
              }`}
            />
          </button>
        )}
      </div>

      <nav
        aria-label="Navegação principal"
        className={`flex-1 overflow-y-auto py-5 ${collapsed ? "px-2" : "px-3"}`}
      >
        <div className="space-y-6">
          {navigationGroups.map((group) => (
            <section key={group.label}>
              <p
                className={
                  collapsed
                    ? "sr-only"
                    : "px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-sidebar-muted"
                }
              >
                {group.label}
              </p>
              <div className="space-y-1">
                {group.items.map((item) => (
                  <SidebarItem
                    key={item.label}
                    {...item}
                    collapsed={collapsed}
                    onNavigate={onNavigate}
                    pathname={pathname}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      </nav>

      <div className={`border-t border-sidebar-line ${collapsed ? "p-2" : "p-3"}`}>
        <div
          className={`flex items-center rounded-control ${
            collapsed ? "justify-center py-2" : "gap-3 px-2 py-2"
          }`}
          title={collapsed ? "Super Admin — Ambiente interno Korus" : undefined}
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-sidebar-line bg-subtle text-[11px] font-bold text-ink">
            SA
          </span>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">Super Admin</p>
              <p className="truncate text-[11px] text-sidebar-muted">
                Ambiente interno Korus
              </p>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
