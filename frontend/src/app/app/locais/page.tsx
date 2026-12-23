import { LocaisScreen } from "@/features/empresa/locais/components/locais-screen";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";

export const metadata = { title: "Locais de estoque | Korus" };
export default async function LocaisPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getServerSession();
  const query = await searchParams;
  const inicial: Record<string, string> = {};
  for (const key of [
    "filialId",
    "contextoFiliais",
    "busca",
    "ativo",
    "pagina",
    "localId",
    "produtoId",
    "aba",
    "moverProdutoId",
    "origemLocalId",
    "filtrosSeparados",
    "saldoPagina",
    "historicoPagina",
    "historicoLocal",
    "historicoProduto",
    "buscaProduto",
    "buscaLocal",
    "historicoBuscaProduto",
    "historicoBuscaLocal",
  ]) {
    if (typeof query[key] === "string") inicial[key] = query[key];
  }
  return (
    <RouteAccess ambiente="empresa" capacidade="ESTOQUE">
      {session.status === "authenticated" &&
        session.identity.perfil !== "SUPER_ADMIN" && (
          <LocaisScreen
            key={session.identity.filialId ?? inicial.filialId ?? ""}
            administrador={session.identity.perfil === "ADMINISTRADOR"}
            filialVinculada={session.identity.filialId}
            inicial={inicial}
          />
        )}
    </RouteAccess>
  );
}
