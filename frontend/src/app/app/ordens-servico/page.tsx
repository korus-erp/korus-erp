import { OsListScreen } from "@/features/empresa/ordens-servico/components/os-list-screen";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";
export const metadata = { title: "Ordens de serviço | Korus" };
export default async function OsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [session, raw] = await Promise.all([getServerSession(), searchParams]);
  const query = new URLSearchParams();
  for (const key of ["filialId", "contextoFiliais", "pagina", "limite", "situacao", "cpf", "busca"]) if (typeof raw[key] === "string") query.set(key, raw[key]);
  const identity = session.status === "authenticated" ? session.identity : null;
  return <RouteAccess ambiente="empresa" capacidade="ORDENS_SERVICO">{identity?.empresaId && identity.perfil !== "SUPER_ADMIN" && <OsListScreen key={query.toString()} empresaId={identity.empresaId} filialId={identity.perfil === "OPERACIONAL" ? identity.filialId : query.get("filialId")} administrador={identity.perfil === "ADMINISTRADOR"} query={query.toString()} />}</RouteAccess>;
}
