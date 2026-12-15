import type { ApplicationNavigationItem } from "@/components/application-shell/navigation";
import type { PerfilEmpresa } from "./empresa-context";

export const empresaNavigationItems: readonly ApplicationNavigationItem[] = [
  { label: "Dashboard", icon: "dashboard", href: "/app/dashboard" },
  { label: "Produtos", icon: "package", href: "/app/produtos" },
  { label: "Categorias", icon: "tag", href: "/app/categorias" },
  { label: "Ordens de serviço", icon: "package", href: "/app/ordens-servico" },
  { label: "Caixas", icon: "package", href: "/app/caixas" },
  { label: "Vendas / PDV", icon: "tag", href: "/app/vendas/nova" },
  {
    label: "Estoque",
    icon: "layers",
    items: [
      { label: "Locais", icon: "building", href: "/app/locais" },
      { label: "Movimentações", icon: "package", href: "/app/estoque" },
    ],
  },
];

export function empresaNavigationForPerfil(
  perfil: PerfilEmpresa,
): readonly ApplicationNavigationItem[] {
  return perfil === "ADMINISTRADOR"
    ? [
        ...empresaNavigationItems,
        { label: "Usuários", icon: "users", href: "/app/usuarios" },
      ]
    : empresaNavigationItems;
}
