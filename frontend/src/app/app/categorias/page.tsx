import type { Metadata } from "next";
import { CategoriesScreen } from "@/features/empresa/categorias/components/categories-screen";
import {
  categoriasSearchParams,
  readCategoriasQuery,
} from "@/features/empresa/categorias/model/categoria";
import { isUuid } from "@/features/empresa/model/identifiers";
import { RouteAccess } from "@/features/session/components/route-access";
import { autorizaAmbiente } from "@/features/session/model/session";
import { getServerSession } from "@/features/session/services/server-session";

export const metadata: Metadata = {
  title: "Categorias | Korus",
};

export default async function CategoriesPage({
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
  for (const key of ["busca", "pagina", "limite"]) {
    const value = raw[key];
    if (typeof value === "string") params.set(key, value);
  }
  const query = readCategoriasQuery(params);
  const requestedFilialId = typeof raw.filialId === "string" && isUuid(raw.filialId)
    ? raw.filialId
    : null;
  const filialIdAtiva = identity?.perfil === "OPERACIONAL"
    ? identity.filialId
    : requestedFilialId;

  return (
    <RouteAccess ambiente="empresa" capacidade="CATALOGO">
      {identity?.empresaId && identity.perfil !== "SUPER_ADMIN" && (
        <CategoriesScreen
          empresaId={identity.empresaId}
          filialIdAtiva={filialIdAtiva}
          initialQuery={query}
          key={`${filialIdAtiva ?? "consolidado"}:${categoriasSearchParams(query)}`}
          perfil={identity.perfil}
        />
      )}
    </RouteAccess>
  );
}
