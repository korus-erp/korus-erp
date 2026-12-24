import { Card } from "@/components/ui/card";
import { PageTitle } from "@/components/ui/page-title";
import { EmptyState } from "@/components/ui/states";
import { isUuid } from "@/features/empresa/model/identifiers";
import { PdvScreen } from "@/features/empresa/vendas/components/pdv-screen";
import { VendasHistorico } from "@/features/empresa/vendas/components/vendas-historico";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";

export const metadata = { title: "Ponto de venda | Korus" };

export default async function NovaVendaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [session, query] = await Promise.all([getServerSession(), searchParams]);
  if (session.status !== "authenticated" || session.identity.perfil === "SUPER_ADMIN" ||
    !session.identity.capacidades?.includes("VENDAS_CAIXA")) {
    return <RouteAccess ambiente="empresa" capacidade="VENDAS_CAIXA">{null}</RouteAccess>;
  }
  const { identity } = session;
  const clientesHabilitados = identity.capacidades?.includes("CLIENTES") === true;
  const filiais = identity.filiaisAtivas ?? [];
  const filialId = identity.perfil === "OPERACIONAL" ? identity.filialId
    : query.contextoFiliais === "todas" ? null : query.filialId ?? (filiais.length === 1 ? filiais[0].id : null);
  const filial = filiais.find(item => item.id === filialId);
  if (typeof filialId !== "string" || !isUuid(filialId) || (identity.perfil === "ADMINISTRADOR" && !filial)) {
    return <section className="space-y-5"><header><PageTitle>Ponto de venda</PageTitle>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Lance produtos e acompanhe as reservas da venda.</p></header>
      <Card className="p-5 sm:p-8"><EmptyState title="Selecione uma filial ativa para operar o PDV" description="" /></Card>
    </section>;
  }
  const filtros = Object.fromEntries(["inicio", "fim", "estado", "vendedorId", "vendedorNome", "clienteId", "pagina"].flatMap(nome => typeof query[nome] === "string" ? [[nome, query[nome]]] : []));
  const carrinho = typeof query.carrinho === "string" && isUuid(query.carrinho) ? query.carrinho : undefined;
  return <PdvScreen key={[identity.usuarioId, filialId, carrinho].join(":")} carrinho={carrinho} usuarioId={identity.usuarioId} filialId={filialId}
    clientesHabilitados={clientesHabilitados}
    clienteSelecionado={clientesHabilitados && identity.empresaId && typeof query.selecaoCliente === "string" && isUuid(query.selecaoCliente) ? { empresaId: identity.empresaId, id: query.selecaoCliente } : undefined}
    filialNome={filial?.nome} empresaNome={identity.empresaNomeFantasia ?? undefined} vendedor={identity.nome ?? "Operador"} administrador={identity.perfil === "ADMINISTRADOR"}
    historico={<VendasHistorico filialId={filialId} clientesHabilitados={clientesHabilitados} initialQuery={filtros} />} />;
}
