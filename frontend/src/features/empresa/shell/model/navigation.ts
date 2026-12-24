import type { ApplicationNavigationItem } from "@/components/application-shell/navigation";
import type { PerfilEmpresa } from "./empresa-context";

import type { CodigoModulo } from "@/features/session/model/session";

const entradas: readonly (ApplicationNavigationItem & { capacidade?: CodigoModulo })[] = [
  { label: "Dashboard", icon: "dashboard", href: "/app/dashboard" },
  { label: "Produtos", icon: "package", href: "/app/produtos", capacidade: "CATALOGO" },
  { label: "Categorias", icon: "tag", href: "/app/categorias", capacidade: "CATALOGO" },
  { label: "Ordens de serviço", icon: "package", href: "/app/ordens-servico", capacidade: "ORDENS_SERVICO" },
  { label: "Caixas", icon: "package", href: "/app/caixas", capacidade: "VENDAS_CAIXA" },
  { label: "Clientes", icon: "users", href: "/app/clientes", capacidade: "CLIENTES" },
  { label: "Orçamentos", icon: "tag", href: "/app/orcamentos", capacidade: "ORCAMENTOS" },
  { label: "Vendas / PDV", icon: "tag", href: "/app/vendas", capacidade: "VENDAS_CAIXA" },
  {
    label: "Estoque",
    capacidade: "ESTOQUE",
    icon: "layers",
    items: [
      { label: "Locais", icon: "building", href: "/app/locais" },
      { label: "Movimentações", icon: "package", href: "/app/estoque" },
    ],
  },
];

export const empresaNavigationItems = entradas.map(({ capacidade: _capacidade, ...entrada }) => entrada);

export function empresaNavigationForPerfil(
  perfil: PerfilEmpresa,
  capacidades: readonly CodigoModulo[] = [],
): readonly ApplicationNavigationItem[] {
  const autorizadas = entradas
    .filter(({ capacidade }) => capacidade === undefined || capacidades.includes(capacidade))
    .map(({ capacidade: _capacidade, ...entrada }) => entrada);
  return perfil === "ADMINISTRADOR"
    ? [
        ...autorizadas,
        { label: "Usuários", icon: "users", href: "/app/usuarios" },
      ]
    : autorizadas;
}
