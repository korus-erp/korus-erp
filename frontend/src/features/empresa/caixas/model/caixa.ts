export type EstadoCaixa = "ABERTO" | "FECHADO";
export type CaixaResumo = { id: string; estado: EstadoCaixa; abertaEm: string };
export const meiosPagamento = {
  DINHEIRO: "Dinheiro", PIX: "PIX", CARTAO_DEBITO: "Cartão de débito", CARTAO_CREDITO: "Cartão de crédito",
} as const;
export type MeioPagamento = keyof typeof meiosPagamento;
export const meios = Object.keys(meiosPagamento) as MeioPagamento[];
export type Contagens = Record<MeioPagamento, string>;
export type FechamentoCaixa = {
  fechadoEm: string;
  contagens: Record<MeioPagamento, { esperado: string; contado: string; diferenca: string }>;
};
export type MovimentoCaixa = {
  id: string;
  tipo: "FUNDO" | "SANGRIA" | "PAGAMENTO_OS" | "PAGAMENTO_VENDA" | "ESTORNO_VENDA" | "DEVOLUCAO_OS" | "RETIFICACAO_OS";
  meio: MeioPagamento;
  valor: string;
  motivo: string | null;
  atorUsuarioId: string;
  atorNome: string | null;
  ocorridoEm: string;
};
export type CaixaDetalhe = CaixaResumo & {
  abertaPorNome: string | null;
  fechadoPorNome: string | null;
  fechadoEm: string | null;
  fundoInicial: string;
  saldoDinheiro: string | null;
  movimentos: MovimentoCaixa[];
  retificacoesOs?: { id: string; osId: string; pagamentoId: string; valor: string; ocorridoEm: string }[];
  fechamento: FechamentoCaixa | null;
};
export type PaginaCaixas = { itens: CaixaResumo[]; total: number; pagina: number; limite: number };
export type OperacaoCaixa = "abertura" | "fundos" | "sangrias";

export const tituloOperacao: Record<OperacaoCaixa, string> = {
  abertura: "Abrir caixa", fundos: "Reforçar fundo", sangrias: "Registrar sangria",
};

export const formatarDataCaixa = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
}).format;

export const rotuloCaixa = (id: string) => "Caixa " + id.slice(-8).toUpperCase();

// O saldo agregado pode exceder o limite de uma entrada monetária individual.
export function formatarSaldo(valor: string) {
  const [inteiros, centavos = "00"] = valor.split(".");
  return `R$ ${inteiros.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${centavos}`;
}

export function extratoCaixa(caixa: CaixaDetalhe) {
  const porData = [...caixa.movimentos].sort((a, b) =>
    Date.parse(b.ocorridoEm) - Date.parse(a.ocorridoEm) || b.id.localeCompare(a.id));
  // A consulta devolve o ledger do mais antigo para o mais recente, inclusive em empates.
  const fundoInicialId = caixa.fundoInicial !== "0.00" ? caixa.movimentos[0]?.id : undefined;
  const zero = BigInt(0);
  const totais = { reforcos: zero, sangrias: zero, recebimentosOs: zero, vendasLiquidas: zero };
  const movimentos = porData.map(movimento => {
    const [inteiros, fracao] = movimento.valor.split(".");
    const centavos = BigInt(inteiros) * BigInt(100) + BigInt(fracao);
    if (movimento.tipo === "ESTORNO_VENDA" || movimento.tipo === "PAGAMENTO_VENDA") {
      const estorno = movimento.tipo === "ESTORNO_VENDA";
      totais.vendasLiquidas += estorno ? -centavos : centavos;
      return { ...movimento, titulo: estorno ? "Estorno de venda" : "Recebimento de venda",
        valorExibido: (estorno ? "− " : "") + formatarSaldo(movimento.valor) };
    }
    if (movimento.tipo === "SANGRIA") {
      totais.sangrias += centavos;
      return { ...movimento, titulo: "Sangria", valorExibido: `− ${formatarSaldo(movimento.valor)}` };
    }
    if (movimento.tipo === "DEVOLUCAO_OS" || movimento.tipo === "RETIFICACAO_OS") {
      totais.recebimentosOs -= centavos;
      const titulo = movimento.tipo === "DEVOLUCAO_OS" ? "Devolução de pagamento de OS" : "Retificação de recebimento de OS";
      return { ...movimento, titulo, valorExibido: `− ${formatarSaldo(movimento.valor)}` };
    }
    if (movimento.tipo === "PAGAMENTO_OS") totais.recebimentosOs += centavos;
    else if (movimento.id !== fundoInicialId) totais.reforcos += centavos;
    const titulo = movimento.tipo === "PAGAMENTO_OS" ? "Recebimento de OS"
      : movimento.id === fundoInicialId ? "Fundo inicial" : "Reforço de fundo";
    return { ...movimento, titulo, valorExibido: formatarSaldo(movimento.valor) };
  });
  return { movimentos, totais };
}

export function formatarTotalCaixa(centavos: bigint): string {
  if (centavos < BigInt(0)) return "− " + formatarTotalCaixa(-centavos);
  const unidade = BigInt(100);
  return formatarSaldo(`${centavos / unidade}.${String(centavos % unidade).padStart(2, "0")}`);
}
