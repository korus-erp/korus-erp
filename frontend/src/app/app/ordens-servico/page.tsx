import { OsListScreen } from "@/features/empresa/ordens-servico/components/os-list-screen";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";
import { isUuid } from "@/features/empresa/model/identifiers";
export const metadata = { title: "Ordens de serviço | Korus" };
export default async function OsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [session, raw] = await Promise.all([getServerSession(), searchParams]);
  const query = new URLSearchParams();
  for (const key of ["filialId", "contextoFiliais", "pagina", "limite", "situacao"]) if (typeof raw[key] === "string") query.set(key, raw[key]);
  if (typeof raw.filtro === "string" && isUuid(raw.filtro)) query.set("filtro", raw.filtro);
  const identity = session.status === "authenticated" ? session.identity : null;
  return <RouteAccess ambiente="empresa" capacidade="ORDENS_SERVICO">{identity?.empresaId && identity.perfil !== "SUPER_ADMIN" && <OsListScreen key={query.toString()} usuarioId={identity.usuarioId} filialId={identity.perfil === "OPERACIONAL" ? identity.filialId : query.get("filialId")} administrador={identity.perfil === "ADMINISTRADOR"} query={query.toString()} />}</RouteAccess>;
}
