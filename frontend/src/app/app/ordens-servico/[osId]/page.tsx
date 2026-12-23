import { OsDetailScreen } from "@/features/empresa/ordens-servico/components/os-detail-screen";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";
import { isUuid } from "@/features/empresa/model/identifiers";
export const metadata = { title: "Detalhe da ordem de serviço | Korus" };
export default async function OsDetailPage({ params, searchParams }: { params: Promise<{ osId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [session, route, raw] = await Promise.all([getServerSession(), params, searchParams]);
  const identity = session.status === "authenticated" ? session.identity : null;
  const filialId = identity?.perfil === "OPERACIONAL" ? identity.filialId : typeof raw.filialId === "string" ? raw.filialId : null;
  const backQuery = new URLSearchParams();
  for (const key of ["filialId", "contextoFiliais", "pagina", "limite", "situacao"]) if (typeof raw[key] === "string") backQuery.set(key, raw[key]);
  if (typeof raw.filtro === "string" && isUuid(raw.filtro)) backQuery.set("filtro", raw.filtro);
  return <RouteAccess ambiente="empresa" capacidade="ORDENS_SERVICO">{identity?.empresaId && identity.perfil !== "SUPER_ADMIN" && <OsDetailScreen anexosHabilitados={process.env.OS_ATTACHMENTS_ENABLED === "true" && process.env.NODE_ENV !== "production"} key={`${route.osId}:${filialId}`} osId={route.osId} filialId={filialId} usuarioId={identity.usuarioId} administrador={identity.perfil === "ADMINISTRADOR"} empresaNomeFantasia={identity.empresaNomeFantasia ?? null} filiaisAtivas={identity.filiaisAtivas ?? []} backQuery={backQuery.toString()} />}</RouteAccess>;
}
