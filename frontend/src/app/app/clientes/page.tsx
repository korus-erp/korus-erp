import { isUuid } from "@/features/empresa/model/identifiers";
import { ClientesScreen } from "@/features/empresa/clientes/components/clientes-screen";
import { consultaInicial, filtrosClientes } from "@/features/empresa/clientes/model/cliente";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";

export const metadata = { title: "Clientes | Korus" };

export default async function ClientesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, query] = await Promise.all([getServerSession(), searchParams]);
  const identity =
    session.status === "authenticated" && session.identity.perfil !== "SUPER_ADMIN"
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
  const params = new URLSearchParams();
  if (typeof query.busca === "string") params.set("busca", query.busca);
  if (typeof query.pagina === "string") params.set("pagina", query.pagina);
  const initialQuery = consultaInicial(params);
  return (
    <RouteAccess ambiente="empresa" capacidade="CLIENTES">
      {identity?.empresaId && (
        <ClientesScreen
          key={`${filialId}:${filtrosClientes(initialQuery)}`}
          empresaId={identity.empresaId}
          filialId={filialId ?? null}
          vendasHabilitadas={identity.capacidades?.includes("VENDAS_CAIXA") === true}
          initialQuery={initialQuery}
        />
      )}
    </RouteAccess>
  );
}
