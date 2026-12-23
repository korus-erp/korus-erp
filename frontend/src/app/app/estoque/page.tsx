import { EstoqueScreen } from "@/features/empresa/estoque/components/estoque-screen";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";

export const metadata = { title: "Estoque e movimentações | Korus" };
export default async function EstoquePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getServerSession();
  const query = await searchParams;
  const inicial: Record<string, string> = {};
  for (const key of [
    "aba",
    "filtrosSeparados",
    "distribuicaoProduto",
    "distribuicaoLocal",
    "distribuicaoBuscaProduto",
    "distribuicaoBuscaLocal",
    "historicoProduto",
    "historicoLocal",
    "historicoClassificacao",
    "historicoTipo",
    "historicoBuscaProduto",
    "historicoBuscaLocal",
    "filialId",
    "contextoFiliais",
    "produtoId",
    "localId",
    "classificacao",
    "tipo",
    "buscaProduto",
    "buscaLocal",
    "pagina",
    "historicoPagina",
    "localPagina",
  ]) {
    if (typeof query[key] === "string") inicial[key] = query[key];
  }
  return (
    <RouteAccess ambiente="empresa" capacidade="ESTOQUE">
      {session.status === "authenticated" &&
        session.identity.perfil !== "SUPER_ADMIN" &&
        session.identity.empresaId && (
          <EstoqueScreen
            key={session.identity.filialId ?? inicial.filialId ?? ""}
            empresaId={session.identity.empresaId}
            administrador={session.identity.perfil === "ADMINISTRADOR"}
            filialVinculada={session.identity.filialId}
            inicial={inicial}
          />
        )}
    </RouteAccess>
  );
}
