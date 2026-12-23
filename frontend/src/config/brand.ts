import type { CSSProperties } from "react";

export type BrandConfig = {
  name: string;
  shortName: string;
  logoUrl?: string;
  logoWideUrl?: string;
  colors: {
    primary: string;
    primaryStrong: string;
    primaryForeground?: string;
    header?: string;
    headerForeground?: string;
    secondary: string;
    success: string;
    warning: string;
    danger: string;
  };
  typography: {
    sans: string;
  };
  radius: {
    card: string;
    control: string;
  };
};

export const korusBrand: BrandConfig = {
  name: "Korus",
  shortName: "K",
  logoUrl: "/assets/brand/logo-korus.svg",
  logoWideUrl: "/assets/brand/korus-extenso-preto.svg",
  colors: {
    primary: "var(--korus-green-500)",
    primaryStrong:
      "color-mix(in srgb, var(--korus-green-500) 70%, var(--ink))",
    secondary: "#0f172a",
    success: "#15803d",
    warning: "#b45309",
    danger: "#dc2626",
  },
  typography: {
    sans: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  radius: {
    card: "1rem",
    control: "0.75rem",
  },
};

export const korusAdminBrand = korusBrand;

export function brandStyle(brand: BrandConfig): CSSProperties {
  return {
    "--brand-primary": brand.colors.primary,
    "--brand-primary-strong": brand.colors.primaryStrong,
    "--brand-primary-foreground": brand.colors.primaryForeground ?? "var(--ink)",
    "--brand-secondary": brand.colors.secondary,
    "--brand-success": brand.colors.success,
    "--brand-warning": brand.colors.warning,
    "--brand-danger": brand.colors.danger,
    "--brand-font-sans": brand.typography.sans,
    "--brand-radius-card": brand.radius.card,
    "--brand-radius-control": brand.radius.control,
    ...(brand.colors.primaryForeground && {
      "--primary-soft": "color-mix(in srgb, var(--brand-primary) 20%, white)",
      "--brand-focus": "var(--ink)",
    }),
    ...(brand.colors.header && {
      "--brand-logo-background": "var(--surface)",
      "--brand-header": brand.colors.header,
      "--brand-header-foreground": brand.colors.headerForeground,
      "--sidebar": brand.colors.header,
      "--sidebar-ink": brand.colors.headerForeground,
      "--sidebar-muted": brand.colors.headerForeground,
      "--sidebar-hover": brand.colors.header,
      "--sidebar-active": brand.colors.header,
    }),
  } as CSSProperties;
}
