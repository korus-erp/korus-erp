import { notFound } from "next/navigation";
import { Card } from "@/components/ui/card";
import { PageTitle } from "@/components/ui/page-title";
import { EmptyState } from "@/components/ui/states";
import { isUuid } from "@/features/empresa/model/identifiers";
import { VendaDetalheScreen } from "@/features/empresa/vendas/components/venda-detalhe-screen";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";

export const metadata = { title: "Detalhe da venda | Korus" };
export default async function VendaPage({ params, searchParams }: {
  params: Promise<{ vendaId: string }>; searchParams: Promise<{ filialId?: string | string[]; contextoFiliais?: string | string[]; retorno?: string | string[] }>;
}) {
  const [route, query, session] = await Promise.all([params, searchParams, getServerSession()]);
  if (!isUuid(route.vendaId)) notFound();
  if (session.status !== "authenticated" || session.identity.perfil === "SUPER_ADMIN" ||
    !session.identity.capacidades?.includes("VENDAS_CAIXA")) {
    return <RouteAccess ambiente="empresa" capacidade="VENDAS_CAIXA">{null}</RouteAccess>;
  }
  const { identity } = session;
  const filiais = identity.filiaisAtivas ?? [];
  const filialId = identity.perfil === "OPERACIONAL" ? identity.filialId : query.contextoFiliais === "todas" ? null : query.filialId ?? (filiais.length === 1 ? filiais[0].id : null);
  const filial = filiais.find(f => f.id === filialId);
  if (typeof filialId !== "string" || !isUuid(filialId) || (identity.perfil === "ADMINISTRADOR" && !filial)) return <section className="space-y-5"><header><PageTitle>Detalhe da venda</PageTitle><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Consulte os registros originais e o pós-venda.</p></header><Card className="p-5 sm:p-8"><EmptyState title="Selecione uma filial para consultar a venda" description="" /></Card></section>;
  const retorno = typeof query.retorno === "string" && query.retorno.startsWith("/app/vendas?") ? query.retorno : undefined;
  return <VendaDetalheScreen clientesHabilitados={identity.capacidades?.includes("CLIENTES") === true} key={route.vendaId + filialId} vendaId={route.vendaId} filialId={filialId} usuarioId={identity.usuarioId} empresaNome={identity.empresaNomeFantasia ?? undefined} filialNome={filial?.nome ?? "Filial ativa"} administrador={identity.perfil === "ADMINISTRADOR"} returnHref={retorno} />;
}
