import { CaixasScreen } from "@/features/empresa/caixas/components/caixas-screen";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { PageTitle } from "@/components/ui/page-title";
import { isUuid } from "@/features/empresa/model/identifiers";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";

export const metadata = { title: "Caixas | Korus" };

export default async function CaixasPage({ searchParams }: { searchParams: Promise<{ filialId?: string | string[] }> }) {
  const [session, query] = await Promise.all([getServerSession(), searchParams]);
  if (session.status !== "authenticated" || session.identity.perfil === "SUPER_ADMIN" ||
    !session.identity.capacidades?.includes("VENDAS_CAIXA")) {
    return <RouteAccess ambiente="empresa" capacidade="VENDAS_CAIXA">{null}</RouteAccess>;
  }
  const { identity } = session;
  const filialId = identity.perfil === "OPERACIONAL" ? identity.filialId : query.filialId;
  if (typeof filialId !== "string" || !isUuid(filialId)) {
    return <section className="space-y-6"><header><PageTitle>Caixas</PageTitle><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Consulte e gerencie os caixas da filial ativa.</p></header><Card className="p-5 sm:p-8"><EmptyState title="Selecione uma filial para consultar os caixas" description="" /></Card></section>;
  }
  const filialAtiva = identity.filiaisAtivas?.find(filial => filial.id.toLowerCase() === filialId.toLowerCase());
  if (identity.perfil === "ADMINISTRADOR" && !filialAtiva) {
    return <p role="alert" className="text-sm text-danger">A filial selecionada não está disponível.</p>;
  }
  return <CaixasScreen key={`${identity.usuarioId}:${filialId}`} filialId={filialId}
    administrador={identity.perfil === "ADMINISTRADOR"}
    filialNome={filialAtiva?.nome} />;
}
