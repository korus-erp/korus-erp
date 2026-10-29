import type { ApplicationNavigationItem } from "@/components/application-shell/navigation";

export const empresaNavigationItems: readonly ApplicationNavigationItem[] = [
  { label: "Dashboard", icon: "dashboard", href: "/app/dashboard" },
  { label: "Produtos", icon: "package", href: "/app/produtos" },
  { label: "Categorias", icon: "tag", href: "/app/categorias" },
  {
    label: "Estoque",
    icon: "layers",
    items: [
      { label: "Locais", icon: "building", href: "/app/locais" },
      { label: "Movimentações", icon: "package", href: "/app/estoque" },
    ],
  },
];
