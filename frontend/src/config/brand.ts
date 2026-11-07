export type BrandConfig = {
  name: string;
  shortName: string;
  logoUrl?: string;
  logoWideUrl?: string;
  colors: {
    primary: string;
    primaryStrong: string;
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
