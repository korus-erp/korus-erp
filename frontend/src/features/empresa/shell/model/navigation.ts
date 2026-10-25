import type { ApplicationNavigationItem } from "@/components/application-shell/navigation";

export const empresaNavigationItems: readonly ApplicationNavigationItem[] = [
  { label: "Dashboard", icon: "dashboard", href: "/app/dashboard" },
  { label: "Produtos", icon: "package", href: "/app/produtos" },
  { label: "Categorias", icon: "tag", href: "/app/categorias" },
  { label: "Estoque", icon: "package", href: "/app/estoque" },
  { label: "Locais de estoque", icon: "building", href: "/app/locais" },
];
