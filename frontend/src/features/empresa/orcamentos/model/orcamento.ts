import { moedaParaDecimal } from "@/lib/moeda";
import type { ClienteSelecao } from "@/features/empresa/clientes/model/cliente";

export function identificacao(cliente: ClienteSelecao | null, vinculado: boolean) {
  if (cliente) return (cliente.nome || "Cliente identificado") + " · " + cliente.documento;
  return vinculado ? "Cliente vinculado sem acesso cadastral" : "Cliente não identificado";
}

export type Produto = {
  produtoId: string;
  nome: string;
  precoUnitario: string;
  referencia?: string;
  saldoLivre?: number | null;
};
export type Item = Produto & { quantidade: number; catalogoVigente?: boolean };
export type Resumo = {
  cliente: ClienteSelecao | null;
  clienteVinculado: boolean;
  id: string;
  numero: string;
  criadoEm: string;
  vendedor: string | null;
  total: string;
  versao: number;
};
export type Detalhe = Resumo & {
  itens: Item[];
  subtotal: string;
  frete: string;
  observacoes: string | null;
};
export type Pagina<T> = {
  itens: T[];
  pagina: number;
  limite: number;
  total: number;
};

export const quantidadeValida = (n: number) =>
  Number.isInteger(n) && n > 0 && n <= 2147483647;
export function disponibilidade({ catalogoVigente, saldoLivre, quantidade }: Item) {
  if (catalogoVigente === false) return "Produto excluído do catálogo";
  if (saldoLivre === undefined) return null;
  if (saldoLivre === null) return "Saldo indisponível para consulta";
  const saldo = `${saldoLivre.toLocaleString("pt-BR")} ${saldoLivre === 1 ? "livre" : "livres"} na filial`;
  if (!quantidadeValida(quantidade)) return saldo;
  if (saldoLivre === 0) return `Sem disponibilidade · ${saldo}`;
  return `${saldoLivre >= quantidade ? "Disponibilidade suficiente" : "Disponibilidade parcial"} · ${saldo}`;
}

export function atualizarSaldos(itens: Item[], produtos: Produto[]) {
  return itens.map((item) => {
    const produto = produtos.find((p) => p.produtoId === item.produtoId);
    return produto
      ? { ...item, catalogoVigente: true, saldoLivre: produto.saldoLivre }
      : item;
  });
}

export function incluir(itens: Item[], produto: Produto, anteriores: Item[] = []) {
  const atual = itens.find((i) => i.produtoId === produto.produtoId);
  if (!atual) {
    if (itens.length >= 200) return null;
    const { nome, precoUnitario, referencia } =
      anteriores.find((i) => i.produtoId === produto.produtoId) ?? produto;
    return [...itens, { ...produto, nome, precoUnitario, referencia, quantidade: 1 }];
  }
  if (!quantidadeValida(atual.quantidade + 1)) return null;
  return itens.map((i) =>
    i === atual
      ? { ...i, quantidade: i.quantidade + 1, saldoLivre: produto.saldoLivre, catalogoVigente: true }
      : i,
  );
}
const centavos = (s: string) => BigInt(s.replace(".", ""));
export function reais(n: bigint | string) {
  const valor = typeof n === "bigint" ? n : centavos(n);
  const inteiro = valor / BigInt(100);
  return (
    "R$ " +
    inteiro.toLocaleString("pt-BR") +
    "," +
    String(valor % BigInt(100)).padStart(2, "0")
  );
}
export function linha(i: Item) {
  return quantidadeValida(i.quantidade)
    ? centavos(i.precoUnitario) * BigInt(i.quantidade)
    : null;
}
export function calcularPrevia(itens: Item[], frete: string) {
  const valor = moedaParaDecimal(frete);
  const subtotal = itens.every((i) => quantidadeValida(i.quantidade))
    ? itens.reduce((s, i) => s + linha(i)!, BigInt(0))
    : null;
  const decimal = valor.estado === "valido" ? valor.decimal : null;
  return {
    subtotal,
    decimal,
    total: decimal && subtotal !== null ? subtotal + centavos(decimal) : null,
  };
}
