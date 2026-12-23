import { MarcaEmpresaProvider } from "@/features/empresa/white-label/components/marca-empresa";
import { getMarcaEmpresa } from "@/features/empresa/white-label/services/publicacao-servidor";
import { notFound } from "next/navigation";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";
import { isUuid } from "@/features/empresa/model/identifiers";
import { VendaDocumentoScreen } from "@/features/empresa/vendas/components/venda-documento-screen";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const metadata = { title: "Comprovante de venda | Korus", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
export default async function ComprovantePage({ params, searchParams }: { params: Promise<{ vendaId: string }>; searchParams: Promise<{ filialId?: string | string[] }> }) {
  const [route, query, session] = await Promise.all([params, searchParams, getServerSession()]);
  if (!isUuid(route.vendaId)) notFound();
  const identity = session.status === "authenticated" && session.identity.perfil !== "SUPER_ADMIN" ? session.identity : null;
  const filiais = identity?.filiaisAtivas ?? [];
  const filialId = identity?.perfil === "OPERACIONAL" ? identity.filialId : query.filialId ?? (filiais.length === 1 ? filiais[0].id : null);
  const filial = filiais.find(f => f.id === filialId);
  const valido = typeof filialId === "string" && isUuid(filialId) && (identity?.perfil === "OPERACIONAL" || !!filial);
  const { marca, empresaId } = await getMarcaEmpresa();
  return <RouteAccess ambiente="empresa" capacidade="VENDAS_CAIXA">
    {identity && (valido ? <MarcaEmpresaProvider marca={marca} empresaId={empresaId}>
      <VendaDocumentoScreen clientesHabilitados={identity.capacidades?.includes("CLIENTES") === true}
        vendaId={route.vendaId} filialId={filialId as string} filialNome={filial?.nome ?? "Filial ativa"}
        empresaNome={identity.empresaNomeFantasia ?? "Nome da empresa indisponível"} />
    </MarcaEmpresaProvider> : <p role="alert">Selecione uma filial ativa no histórico para emitir o comprovante.</p>)}
  </RouteAccess>;
}
