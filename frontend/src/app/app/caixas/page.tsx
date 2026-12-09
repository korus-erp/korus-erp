import { CaixasScreen } from "@/features/empresa/caixas/components/caixas-screen";
import { isUuid } from "@/features/empresa/model/identifiers";
import { getServerSession } from "@/features/session/services/server-session";

export const metadata = { title: "Caixas | Korus" };

export default async function CaixasPage({ searchParams }: { searchParams: Promise<{ filialId?: string | string[] }> }) {
  const [session, query] = await Promise.all([getServerSession(), searchParams]);
  if (session.status !== "authenticated" || session.identity.perfil === "SUPER_ADMIN") return null;
  const { identity } = session;
  const filialId = identity.perfil === "OPERACIONAL" ? identity.filialId : query.filialId;
  if (typeof filialId !== "string" || !isUuid(filialId)) {
    return <p role="status" className="text-sm text-muted">Selecione uma filial ativa para consultar os caixas.</p>;
  }
  const filialAtiva = identity.filiaisAtivas?.find(filial => filial.id.toLowerCase() === filialId.toLowerCase());
  if (identity.perfil === "ADMINISTRADOR" && !filialAtiva) {
    return <p role="alert" className="text-sm text-danger">A filial selecionada não está disponível.</p>;
  }
  return <CaixasScreen key={`${identity.usuarioId}:${filialId}`} filialId={filialId}
    administrador={identity.perfil === "ADMINISTRADOR"}
    filialNome={filialAtiva?.nome} />;
}
