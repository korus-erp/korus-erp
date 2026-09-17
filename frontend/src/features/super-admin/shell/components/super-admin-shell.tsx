"use client";

import { useState, type ReactNode } from "react";
import { korusAdminBrand } from "@/config/brand";
import { Header } from "./header";
import { Sidebar } from "./sidebar";
import { Icon } from "@/components/ui/icons";

export function SuperAdminShell({ children }: { children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);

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
      className="min-h-screen bg-app-bg text-ink"
      data-admin-theme="korus"
      style={themeStyle}
    >
      <div className="fixed inset-y-0 left-0 z-40 hidden lg:block">
        <Sidebar />
      </div>

      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            aria-label="Fechar menu principal"
            className="absolute inset-0 bg-overlay"
            onClick={() => setMenuOpen(false)}
            type="button"
          />
          <div className="relative h-full w-[17rem] shadow-2xl">
            <Sidebar onNavigate={() => setMenuOpen(false)} />
            <button
              aria-label="Fechar menu principal"
              className="icon-button absolute right-3 top-5 border-sidebar-line bg-sidebar-hover text-white"
              onClick={() => setMenuOpen(false)}
              type="button"
            >
              <Icon name="x" />
            </button>
          </div>
        </div>
      )}

      <div className="min-w-0 lg:pl-[17rem]">
        <Header onOpenMenu={() => setMenuOpen(true)} />
        <main className="mx-auto w-full max-w-[100rem] p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
