"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { korusAdminBrand } from "@/config/brand";
import { Header } from "./header";
import { Sidebar } from "./sidebar";

export function SuperAdminShell({
  activeNavigationHref,
  children,
}: {
  activeNavigationHref?: string;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const themeStyle = {
    "--brand-primary": korusAdminBrand.colors.primary,
    "--brand-primary-strong": korusAdminBrand.colors.primaryStrong,
    "--brand-secondary": korusAdminBrand.colors.secondary,
    "--brand-success": korusAdminBrand.colors.success,
    "--brand-warning": korusAdminBrand.colors.warning,
    "--brand-danger": korusAdminBrand.colors.danger,
    "--brand-font-sans": korusAdminBrand.typography.sans,
    "--brand-radius-card": korusAdminBrand.radius.card,
    "--brand-radius-control": korusAdminBrand.radius.control,
  } as React.CSSProperties;

  return (
    <div
      className="min-h-screen bg-surface text-ink"
      data-admin-theme="korus"
      style={themeStyle}
    >
      <div
        className={`fixed inset-y-0 left-0 z-40 hidden border-r border-sidebar-line bg-sidebar transition-[width] duration-200 ease-out lg:block ${
          sidebarCollapsed ? "w-16" : "w-60"
        }`}
      >
        <Sidebar
          activePathname={activeNavigationHref}
          collapsed={sidebarCollapsed}
          onToggle={() => setSidebarCollapsed((collapsed) => !collapsed)}
        />
      </div>

      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            aria-label="Fechar menu principal"
            className="absolute inset-0 cursor-pointer bg-overlay"
            onClick={() => setMenuOpen(false)}
            type="button"
          />
          <div className="relative h-full w-60 border-r border-sidebar-line bg-sidebar shadow-xl">
            <Sidebar
              activePathname={activeNavigationHref}
              onNavigate={() => setMenuOpen(false)}
            />
            <Button
              aria-label="Fechar menu principal"
              className="absolute right-3 top-3 h-8 w-8 border-sidebar-line bg-surface text-ink"
              onClick={() => setMenuOpen(false)}
              size="icon"
              variant="secondary"
            >
              <Icon name="x" />
            </Button>
          </div>
        </div>
      )}

      <div
        className={`min-w-0 transition-[padding] duration-200 ease-out ${
          sidebarCollapsed ? "lg:pl-16" : "lg:pl-60"
        }`}
      >
        <Header onOpenMenu={() => setMenuOpen(true)} />
        <main className="mx-auto min-h-[calc(100dvh-4rem)] w-full max-w-[96rem] bg-surface px-4 py-6 sm:px-6 sm:py-8 lg:px-10 lg:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}
