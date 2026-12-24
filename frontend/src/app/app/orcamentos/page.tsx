import { isUuid } from "@/features/empresa/model/identifiers";
import { OrcamentosScreen } from "@/features/empresa/orcamentos/components/orcamentos-screen";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";

export const metadata = { title: "Orçamentos | Korus" };

export default async function OrcamentosPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, query] = await Promise.all([
    getServerSession(),
    searchParams,
  ]);
  const identity =
    session.status === "authenticated" &&
    session.identity.perfil !== "SUPER_ADMIN"
      ? session.identity
      : null;
  const filiais = identity?.filiaisAtivas ?? [];
  const solicitada =
    typeof query.filialId === "string" && isUuid(query.filialId)
      ? filiais.find((filial) => filial.id === query.filialId)?.id
      : undefined;
  const filialId =
    identity?.perfil === "OPERACIONAL"
      ? identity.filialId
      : query.contextoFiliais === "todas"
        ? null
        : (solicitada ?? (filiais.length === 1 ? filiais[0].id : null));
  return (
    <RouteAccess ambiente="empresa" capacidade="ORCAMENTOS">
      {identity?.empresaId && (
        <OrcamentosScreen
          key={[identity.empresaId, identity.usuarioId, filialId, identity.capacidades?.includes("CLIENTES")].join(":")}
          conversaoHabilitada={["ORCAMENTOS", "CATALOGO", "VENDAS_CAIXA", "ESTOQUE"].every(
            codigo => identity.capacidades?.some(c => c === codigo),
          )}
          clientesHabilitados={identity.capacidades?.includes("CLIENTES") === true}
          filiais={filiais}
          empresaId={identity.empresaId}
          filialId={filialId ?? null}
        />
      )}
    </RouteAccess>
  );
}
