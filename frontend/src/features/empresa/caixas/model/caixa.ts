export type EstadoCaixa = "ABERTO" | "FECHADO";
export type CaixaResumo = { id: string; estado: EstadoCaixa; abertaEm: string };
export type MovimentoCaixa = {
  id: string;
  tipo: "FUNDO" | "SANGRIA" | "PAGAMENTO_OS";
  meio: string;
  valor: string;
  motivo: string | null;
  atorUsuarioId: string;
  atorNome: string | null;
  ocorridoEm: string;
};
export type CaixaDetalhe = CaixaResumo & {
  fechadoEm: string | null;
  fundoInicial: string;
  saldoDinheiro: string | null;
  movimentos: MovimentoCaixa[];
};
export type PaginaCaixas = { itens: CaixaResumo[]; total: number; pagina: number; limite: number };
export type OperacaoCaixa = "abertura" | "fundos" | "sangrias";

export const tituloOperacao: Record<OperacaoCaixa, string> = {
  abertura: "Abrir caixa", fundos: "Reforçar fundo", sangrias: "Registrar sangria",
};

export const formatarDataCaixa = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "short",
}).format;

export const rotuloCaixa = (id: string) => "Caixa " + id.slice(-8).toUpperCase();

// O saldo agregado pode exceder o limite de uma entrada monetária individual.
export function formatarSaldo(valor: string) {
  const [inteiros, centavos = "00"] = valor.split(".");
  return `R$ ${inteiros.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${centavos}`;
}
