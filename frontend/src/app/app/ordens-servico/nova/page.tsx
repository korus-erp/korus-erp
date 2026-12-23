import { OsOpenScreen } from "@/features/empresa/ordens-servico/components/os-open-screen";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";
export const metadata = { title: "Abrir ordem de serviço | Korus" };
export default async function NovaOsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [session, raw] = await Promise.all([getServerSession(), searchParams]);
  const identity = session.status === "authenticated" ? session.identity : null;
  const filialId = identity?.perfil === "OPERACIONAL" ? identity.filialId : typeof raw.filialId === "string" ? raw.filialId : null;
  const origemGarantiaId = typeof raw.origemGarantia === "string" ? raw.origemGarantia : undefined;
  return <RouteAccess ambiente="empresa" capacidade="ORDENS_SERVICO">{identity?.empresaId && identity.perfil !== "SUPER_ADMIN" && <OsOpenScreen key={`${filialId}:${origemGarantiaId}`} anexosHabilitados={process.env.OS_ATTACHMENTS_ENABLED === "true" && process.env.NODE_ENV !== "production"} filialId={filialId} origemGarantiaId={origemGarantiaId} />}</RouteAccess>;
}
