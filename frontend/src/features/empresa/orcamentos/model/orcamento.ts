import { moedaParaDecimal } from "@/lib/moeda";
import type { ClienteSelecao } from "@/features/empresa/clientes/model/cliente";

export function identificacao(cliente: Pick<ClienteSelecao, "nome" | "documento"> | null, vinculado: boolean) {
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
export type EscolhaPreco = "VIGENTE" | "ANTERIOR";
export type ComparacaoPreco = {
  produtoId: string;
  capturadoEm: string;
  preservarAte: string;
  vigente: { precoUnitario: string; referencia: string } | null;
  exigeExcecao: boolean;
  precoDaProposta?: boolean;
  precoAnterior?: string;
};
export type ItemParaSalvar = Item & { escolhaPreco?: EscolhaPreco };
export const estadosOrcamento = {
  RASCUNHO: "Rascunho",
  EMITIDO: "Emitido",
  EM_CONVERSAO: "Em conversão",
  CONVERTIDO: "Convertido",
  EXPIRADO: "Expirado",
  SUBSTITUIDA: "Versão substituída",
  CANCELADO: "Cancelado",
};

export const situacoesVenda = {
  CANCELADA: "Cancelada",
  EXPIRADA: "Expirada",
  CONCLUIDA: "Concluída",
  DEVOLVIDA_PARCIAL: "Devolução parcial",
  DEVOLVIDA_INTEGRAL: "Devolução integral",
};

export type Resumo = {
  estado: keyof typeof estadosOrcamento;
  podeCancelar?: boolean;
  substituida?: boolean;
  revisaoAtiva?: boolean;
  cliente: Pick<ClienteSelecao, "nome" | "documento"> | null;
  clienteVinculado: boolean;
  id: string;
  numero: string;
  criadoEm: string;
  vendedor: string | null;
  total: string;
  versao: number;
};
export type Filiais = readonly {id:string;nome:string}[];
export type Filtros = Partial<Record<"numero"|"vendedor"|"nome"|"documento"|"estado"|"criacao"|"validade"|"filialId",string>>;
export type ResumoLista = Resumo & {filial?:string;versaoComercial?:number; validadeAte?:string};
export type Documento = Omit<Resumo,"criadoEm"> & {
  versaoComercial: number;
  tentativas?: {
    criadaEm: string;
    estado: "ATIVA" | "ENCERRADA" | "CONCLUIDA";
    vendaId?: string;
    podeRetomar?: boolean;
    situacaoVenda?: keyof typeof situacoesVenda;
  }[];
  versaoAtual: number;
  emitidoEm: string;
  validadeAte: string;
  empresa: string;
  filial: string;
  endereco: string;
  contato: string;
  cnpj: string;
  responsavel: string;
  condicoes: string;
  observacoes: string | null;
  subtotal: string;
  frete: string;
  itens: { nome: string; atributos: string[]; quantidade: number; precoUnitario: string; total: string }[];
};
export type Detalhe = Resumo & {
  cliente: ClienteSelecao | null;
  janelaValidade?: {minima: string; sugerida: string; maxima: string};
  itens: Item[];
  subtotal: string;
  frete: string;
  observacoes: string | null;
  conferenciaPrecos?: {
    podeAutorizarExcecao: boolean;
    itens: ComparacaoPreco[];
  };
};

export function prepararPrecos(
  itens: Item[],
  conferencia: Detalhe["conferenciaPrecos"],
  escolhas: Record<string, EscolhaPreco>,
  validade?: string,
) {
  const porProduto = new Map(conferencia?.itens.map((preco) => [preco.produtoId, preco]));
  const linhas = itens.map((item) => {
    const preco = porProduto.get(item.produtoId);
    const estendePrazo = preco?.precoDaProposta && validade &&
      validade > new Date(preco.preservarAte).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    const comparacao = estendePrazo ? { ...preco, exigeExcecao: true } : preco;
    const vigente = comparacao?.vigente;
    const anterior = comparacao?.precoAnterior ?? item.precoUnitario;
    const mudou = !!vigente && vigente.precoUnitario !== anterior;
    const preservar = mudou && escolhas[item.produtoId] === "ANTERIOR";
    const paraSalvar: ItemParaSalvar = vigente ? {
      ...item,
      precoUnitario: preservar ? anterior : vigente.precoUnitario,
      referencia: vigente.referencia,
      escolhaPreco: preservar ? "ANTERIOR" : undefined,
    } : item;
    return { item, comparacao, mudou, preservar, paraSalvar };
  });
  const alteradas = linhas.filter((linha) => linha.mudou);
  return {
    linhas,
    itensCalculados: linhas.map((linha) => linha.paraSalvar),
    elegiveis: alteradas.filter((linha) => !linha.comparacao?.exigeExcecao),
    mudou: alteradas.length > 0,
    preservando: alteradas.some((linha) => linha.preservar),
    precisaJustificar: alteradas.some((linha) => linha.preservar && linha.comparacao?.exigeExcecao),
  };
}

export function conservarEscolhasRevisadas(
  anterior: Detalhe["conferenciaPrecos"],
  atual: Detalhe["conferenciaPrecos"],
  escolhas: Record<string, EscolhaPreco>,
) {
  const porProduto = new Map(anterior?.itens.map((preco) => [preco.produtoId, preco.vigente?.referencia]));
  return Object.fromEntries(
    (atual?.itens ?? [])
      .filter((preco) => escolhas[preco.produtoId] && preco.vigente &&
        preco.vigente.referencia === porProduto.get(preco.produtoId) &&
        (!preco.exigeExcecao || atual?.podeAutorizarExcecao))
      .map((preco) => [preco.produtoId, escolhas[preco.produtoId]]),
  );
}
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
