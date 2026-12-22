import type { Metadata } from "next";
import { ProductsScreen } from "@/features/empresa/produtos/components/products-screen";
import {
  produtosSearchParams,
  readProdutosQuery,
} from "@/features/empresa/produtos/model/produto";
import { RouteAccess } from "@/features/session/components/route-access";
import { autorizaAmbiente } from "@/features/session/model/session";
import { getServerSession } from "@/features/session/services/server-session";

export const metadata: Metadata = {
  title: "Produtos | Korus",
};

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, raw] = await Promise.all([getServerSession(), searchParams]);
  const identity = session.status === "authenticated" &&
    autorizaAmbiente(session.identity.perfil, "empresa")
    ? session.identity
    : null;
  const params = new URLSearchParams();
  for (const key of ["filialId", "busca", "categoriaId", "condicao", "pagina", "limite"]) {
    const value = raw[key];
    if (typeof value === "string") params.set(key, value);
  }
  const query = readProdutosQuery(
    params,
    identity?.perfil === "OPERACIONAL" ? identity.filialId ?? undefined : undefined,
  );

  return (
    <RouteAccess ambiente="empresa" capacidade="CATALOGO">
      {identity?.empresaId && identity.perfil !== "SUPER_ADMIN" && (
        <ProductsScreen
          empresaId={identity.empresaId}
          filialIdVinculada={identity.filialId}
          initialQuery={query}
          key={produtosSearchParams(query).toString()}
          perfil={identity.perfil}
        />
      )}
    </RouteAccess>
  );
}
