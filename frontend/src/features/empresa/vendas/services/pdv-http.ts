export type Produto = {
  id: string;
  nome: string;
  codigoBarras: string | null;
  precoVenda: string | null;
  controleEstoque: "QUANTIDADE" | "UNIDADES";
};

export type Unidade = { id: string; produtoId: string; localAtualId: string; imeis: string[] };
export type Saldo = { localId: string; local: string; disponivel: number };
export type Cliente = { id: string; nome: string | null } &
  ({ cpf: string; cnpj?: never } | { cpf?: never; cnpj: string });
export type ItemVenda = {
  origem?: "ORCAMENTO" | "ADICIONAL";
  localDescricao?: string;
  id: string;
  produtoId: string;
  localId: string;
  nomeProduto: string;
  controleEstoque: Produto["controleEstoque"];
  quantidade: number;
  precoUnitario: string;
  unidadesIds: string[];
  reservas: { estado: string }[];
};
export type Venda = {
  id: string;
  caixaId: string;
  estado: string;
  versao: number;
  expiraEm: string | null;
};
export type Carrinho = { itens: ItemVenda[]; subtotal: string };
export type Comercial = {
  subtotal: string; totalLiquido: string; valorMonetario: string;
  ajuste: { tipo: "DESCONTO" | "ACRESCIMO"; modalidade: "FIXO" | "PERCENTUAL"; valor: string } | null;
  divergenciaPrecoOrcamento?: boolean; exigeAprovacao: boolean; elegivelComercialmente: boolean;
  estadoAprovacao: string; aprovacaoId: string | null; limite: string;
};
export type VendaDetalhe = Venda & Carrinho & { vendedor?: { nome: string | null }; cliente: Cliente | null; comercial?: Comercial };
export type Resultado = { venda: Venda; carrinho?: Carrinho; repetida: boolean };
type Pagina<T> = { itens: T[]; total: number; pagina: number; limite: number };

export class ErroPdv extends Error {
  constructor(readonly status: number) { super("Falha no PDV."); }
}

export async function solicitarPdv<T>(filialId: string, path: string, options: RequestInit = {}) {
  const [recurso, query] = path.split("?");
  const params = new URLSearchParams(query);
  params.set("filialId", filialId);
  const url = "/api/empresa/pdv" + recurso + "?" + params;
  const response = await fetch(url, { ...options, cache: "no-store" });
  if (!response.ok) throw new ErroPdv(response.status);
  return response.json() as Promise<T>;
}

export function consultar<T>(filialId: string, filtro: Record<string, unknown>) {
  return solicitarPdv<T>(filialId, "/consulta", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(filtro),
  });
}

export async function consultarLista<T>(filialId: string, filtro: Record<string, unknown>) {
  const primeira = await consultar<Pagina<T>>(filialId, { ...filtro, pagina: 1 });
  const itens = [...primeira.itens];
  for (let pagina = 2; (pagina - 1) * primeira.limite < primeira.total; pagina++) {
    const resposta = await consultar<Pagina<T>>(filialId, { ...filtro, pagina });
    itens.push(...resposta.itens);
  }
  return itens;
}
