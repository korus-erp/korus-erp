"use client";

import Link from "next/link";
import Image from "next/image";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";
import {
  Building2,
  ChevronRight,
  ClipboardList,
  Layers3,
  LayoutDashboard,
  Mail,
  Package,
  Tag,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { useMediaQuery } from "@/components/ui/use-media-query";
import type { BrandConfig } from "@/config/brand";
import {
  isNavigationItemActive,
  preserveNavigationSearchParams,
  type ApplicationNavigationItem,
} from "./navigation";

type ApplicationShellProps = {
  activeNavigationHref?: string;
  contentBackground?: "surface" | "app";
  className?: string;
  brand: BrandConfig;
  children: ReactNode;
  contextControl?: ReactNode;
  contextStatus?: string;
  headerTitle: string;
  navigationLabel: string;
  navigationItems: readonly ApplicationNavigationItem[];
  profileAction: ReactNode;
  profileInitials: string;
  profileLabel: string;
  profileName?: string;
  preservedNavigationSearchParams?: readonly string[];
};

const navigationIcons: Record<ApplicationNavigationItem["icon"], LucideIcon> = {
  audit: ClipboardList,
  building: Building2,
  dashboard: LayoutDashboard,
  layers: Layers3,
  mail: Mail,
  package: Package,
  tag: Tag,
  users: UsersRound,
};

function SidebarItem({
  items,
  label,
  icon,
  href,
  collapsed,
  pathname,
  onNavigate,
}: ApplicationNavigationItem & {
  collapsed: boolean;
  pathname: string;
  onNavigate?: () => void;
}) {
  const submenuId = useId();
  const childActive =
    items?.some((child) => isNavigationItemActive(pathname, child.href)) ??
    false;
  const [expanded, setExpanded] = useState(childActive);
  const NavigationIcon = navigationIcons[icon];
  const [previousPath, setPreviousPath] = useState(pathname);
  if (previousPath !== pathname) {
    setPreviousPath(pathname);
    if (childActive) setExpanded(true);
  }
  if (items?.length)
    return (
      <>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={submenuId}
          title={collapsed ? label : undefined}
          className={`sidebar-item cursor-pointer ${childActive ? "bg-subtle text-ink" : ""} ${collapsed ? "sidebar-item-collapsed" : ""}`}
          onClick={() => setExpanded((value) => !value)}
        >
          <NavigationIcon aria-hidden="true" className="h-[1.125rem] w-[1.125rem] shrink-0" />
          <span className={collapsed ? "sr-only" : "flex-1 text-left"}>
            {label}
          </span>
          {!collapsed && (
            <ChevronRight
              aria-hidden="true"
              className={`h-3.5 w-3.5 transition-transform duration-200 ease-in-out motion-reduce:transition-none ${expanded ? "rotate-90" : ""}`}
            />
          )}
        </button>
        <div
          id={submenuId}
          aria-hidden={!expanded}
          inert={!expanded}
          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-in-out motion-reduce:transition-none ${expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
        >
          <div className="min-h-0 overflow-hidden">
            <ul
              className={
                collapsed
                  ? "mt-2 space-y-1"
                  : "my-2 ml-6 space-y-1 border-l border-line pl-3"
              }
            >
              {items.map((child) => (
                <li key={child.label}>
                  <SidebarItem
                    {...child}
                    collapsed={collapsed}
                    pathname={pathname}
                    onNavigate={onNavigate}
                  />
                </li>
              ))}
            </ul>
          </div>
        </div>
      </>
    );
  const active = isNavigationItemActive(pathname, href);
  const itemClassName = `sidebar-item ${
    collapsed ? "sidebar-item-collapsed" : ""
  } ${active ? "sidebar-item-active" : ""}`;
  const content = (
    <>
      <NavigationIcon aria-hidden="true" className="h-[1.125rem] w-[1.125rem] shrink-0" />
      <span className={collapsed ? "sr-only" : "flex-1"}>
        {label}
        {collapsed && !href ? " — Em breve" : ""}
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

function ApplicationSidebar({
  activePathname,
  brand,
  collapsed = false,
  navigationLabel,
  navigationItems,
  preservedSearchParams = [],
  onNavigate,
  onToggle,
  footer,
}: {
  activePathname?: string;
  brand: BrandConfig;
  collapsed?: boolean;
  navigationLabel: string;
  navigationItems: readonly ApplicationNavigationItem[];
  preservedSearchParams?: readonly string[];
  onNavigate?: () => void;
  onToggle?: () => void;
  footer?: ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const navigationPathname = activePathname ?? pathname;
  const logoUrl = collapsed ? brand.logoUrl : brand.logoWideUrl || brand.logoUrl;
  const wideLogo = !collapsed && !!brand.logoWideUrl;

  return (
    <aside
      data-shell-sidebar
      data-collapsed={collapsed}
      className="relative flex h-full w-full flex-col bg-sidebar text-sidebar-ink"
    >
      <div
        className={`flex h-16 shrink-0 items-center border-b border-sidebar-line ${
          collapsed ? "justify-center px-2" : "px-4"
        }`}
      >
        <span
          data-shell-logo
          data-shell-brand
          aria-label={brand.name}
          role="img"
          className={
            logoUrl
              ? wideLogo
                ? "relative h-12 w-36 shrink-0"
                : "relative h-8 w-8 shrink-0"
              : "grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-ink text-sm font-black text-white shadow-logo"
          }
        >
          {logoUrl ? (
            <Image
              alt=""
              className="object-contain"
              fill
              sizes={wideLogo ? "144px" : "32px"}
              src={logoUrl}
              unoptimized
            />
          ) : (
            brand.shortName
          )}
        </span>

        {onToggle && (
          <Button
            aria-label={
              collapsed ? "Expandir menu lateral" : "Recolher menu lateral"
            }
            className="absolute -right-3 top-[1.125rem] hidden h-7 w-7 rounded-full border-sidebar-line bg-surface text-sidebar-muted shadow-sm hover:bg-subtle hover:text-sidebar-ink lg:inline-flex"
            onClick={onToggle}
            size="icon"
            title={
              collapsed ? "Expandir menu lateral" : "Recolher menu lateral"
            }
            variant="secondary"
          >
            <ChevronRight
              aria-hidden="true"
              className={`h-3.5 w-3.5 transition-transform duration-200 ${
                collapsed ? "" : "rotate-180"
              }`}
            />
          </Button>
        )}
      </div>

      <nav
        aria-label={navigationLabel}
        className={`min-h-0 flex-1 overflow-x-hidden overflow-y-auto py-6 ${collapsed ? "px-2" : "px-3"}`}
      >
        <ul className="space-y-1">
          {navigationItems.map((item) => (
            <li key={item.label}>
              <SidebarItem
                {...item}
                items={item.items?.map((child) => ({
                  ...child,
                  href: child.href
                    ? preserveNavigationSearchParams(
                        child.href,
                        new URLSearchParams(searchParams.toString()),
                        preservedSearchParams,
                      )
                    : undefined,
                }))}
                collapsed={collapsed}
                href={
                  item.href
                    ? preserveNavigationSearchParams(
                        item.href,
                        new URLSearchParams(searchParams.toString()),
                        preservedSearchParams,
                      )
                    : undefined
                }
                onNavigate={onNavigate}
                pathname={navigationPathname}
              />
            </li>
          ))}
        </ul>
      </nav>
      {footer}
    </aside>
  );
}

function ApplicationHeader({
  contextControl,
  contextStatus,
  headerTitle,
  onOpenMenu,
  profileAction,
  profileInitials,
  profileLabel,
  menuButtonId,
}: Pick<
  ApplicationShellProps,
  | "contextControl"
  | "contextStatus"
  | "headerTitle"
  | "profileAction"
  | "profileInitials"
  | "profileLabel"
> & { onOpenMenu: () => void; menuButtonId: string }) {
  return (
    <header
      data-shell-header
      className="z-20 flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3 sm:h-16 sm:flex-nowrap sm:px-6 sm:py-0 lg:px-8"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Button
          id={menuButtonId}
          aria-label="Abrir menu principal"
          className="lg:hidden"
          onClick={onOpenMenu}
          size="icon"
          variant="secondary"
        >
          <Icon name="menu" />
        </Button>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink sm:text-base">
            {headerTitle}
          </p>
          {contextStatus && (
            <p className="truncate text-xs text-muted">{contextStatus}</p>
          )}
        </div>
      </div>
      {contextControl && <div className="order-3 min-w-0 w-full sm:order-none sm:w-auto">{contextControl}</div>}
      {profileAction && <div className="hidden shrink-0 items-center gap-2 lg:flex lg:gap-3">
        <div className="hidden text-right sm:block">
          <p className="text-xs text-muted">Perfil</p>
          <p className="text-sm font-semibold text-ink">{profileLabel}</p>
        </div>
        <span
          aria-hidden="true"
          className="grid h-9 w-9 place-items-center rounded-full border border-line bg-subtle text-[11px] font-bold text-ink"
        >
          {profileInitials}
        </span>
        {profileAction}
      </div>}
    </header>
  );
}

export function ApplicationShell({
  activeNavigationHref,
  contentBackground = "surface",
  className,
  brand,
  children,
  contextControl,
  contextStatus,
  headerTitle,
  navigationLabel,
  navigationItems,
  profileAction,
  profileInitials,
  profileLabel,
  profileName,
  preservedNavigationSearchParams = [],
}: ApplicationShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const mobileLayout = useMediaQuery("(max-width: 1023px)");
  const menuButtonId = useId();

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => { if (desktop.matches) setMenuOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  const themeStyle = {
    "--brand-primary": brand.colors.primary,
    "--brand-primary-strong": brand.colors.primaryStrong,
    "--brand-secondary": brand.colors.secondary,
    "--brand-success": brand.colors.success,
    "--brand-warning": brand.colors.warning,
    "--brand-danger": brand.colors.danger,
    "--brand-font-sans": brand.typography.sans,
    "--brand-radius-card": brand.radius.card,
    "--brand-radius-control": brand.radius.control,
  } as CSSProperties;

  const sidebar = (mobile = false) => (
    <ApplicationSidebar
      activePathname={activeNavigationHref}
      brand={brand}
      collapsed={mobile ? false : sidebarCollapsed}
      navigationLabel={navigationLabel}
      navigationItems={navigationItems}
      preservedSearchParams={preservedNavigationSearchParams}
      onNavigate={mobile ? () => setMenuOpen(false) : undefined}
      footer={mobile ? <footer data-shell-profile className="shrink-0 space-y-3 border-t border-sidebar-line p-4">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line bg-subtle text-[11px] font-bold text-ink">{profileInitials}</span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">{profileLabel}</p>
            <p className="mt-1 break-words text-xs text-muted"><span className="font-medium">Usuário: </span>{profileName?.trim() || "Nome indisponível"}</p>
          </div>
        </div>
        {profileAction}
      </footer> : undefined}
      onToggle={
        mobile
          ? undefined
          : () => setSidebarCollapsed((collapsed) => !collapsed)
      }
    />
  );

  return (
    <div
      className={`h-dvh overflow-hidden bg-surface text-ink ${className ?? ""}`}
      data-application-shell="true"
      style={themeStyle}
    >
      <div
        className={`fixed inset-y-0 left-0 z-40 hidden border-r border-sidebar-line bg-sidebar transition-[width] duration-200 ease-out lg:block ${
          sidebarCollapsed ? "w-16" : "w-60"
        }`}
      >
        {sidebar()}
      </div>

      <DialogPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay lg:hidden" />
          <DialogPrimitive.Content aria-describedby={undefined} style={themeStyle}
            onCloseAutoFocus={event => { event.preventDefault(); document.getElementById(menuButtonId)?.focus(); }}
            className="fixed inset-y-0 left-0 z-50 w-60 max-w-[calc(100%-2rem)] border-r border-sidebar-line bg-sidebar text-sidebar-ink shadow-xl focus:outline-none lg:hidden">
            <DialogPrimitive.Title className="sr-only">Menu principal</DialogPrimitive.Title>
            {sidebar(true)}
            <DialogPrimitive.Close asChild><Button
              aria-label="Fechar menu principal"
              className="absolute right-3 top-3 h-8 w-8 border-sidebar-line bg-surface text-ink"
              size="icon"
              variant="secondary"
            >
              <Icon name="x" />
            </Button></DialogPrimitive.Close>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <div
        className={`flex h-full min-w-0 flex-col transition-[padding] duration-200 ease-out ${
          sidebarCollapsed ? "lg:pl-16" : "lg:pl-60"
        }`}
      >
        <ApplicationHeader
          contextControl={contextControl}
          contextStatus={contextStatus}
          headerTitle={headerTitle}
          onOpenMenu={() => setMenuOpen(true)}
          menuButtonId={menuButtonId}
          profileAction={mobileLayout ? undefined : profileAction}
          profileInitials={profileInitials}
          profileLabel={profileLabel}
        />
        <main
          data-shell-content
          aria-label="Conteúdo principal"
          tabIndex={0}
          className={`korus-scrollbar min-h-0 min-w-0 w-full flex-1 overflow-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-strong ${contentBackground === "app" ? "bg-app-bg" : "bg-surface"}`}
        >
          <div className="mx-auto w-full max-w-[96rem] px-4 py-6 sm:px-6 sm:py-8 lg:px-10 lg:py-10">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
