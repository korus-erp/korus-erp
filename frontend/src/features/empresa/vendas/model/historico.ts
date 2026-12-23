import type { VendaDetalhe, Cliente } from "../services/pdv-http";
import type { MeioPagamento } from "@/features/empresa/caixas/model/caixa";

export type Pagina<T> = { itens: T[]; total: number; pagina: number; limite: number };
export const estadosVenda = {
  EM_ANDAMENTO: "Em andamento", AGUARDANDO_APROVACAO_DESCONTO: "Aguardando aprovação de desconto",
  CONCLUIDA: "Concluída", CANCELADA: "Cancelada", EXPIRADA: "Expirada",
  DEVOLVIDA_PARCIAL: "Devolvida parcialmente", DEVOLVIDA_INTEGRAL: "Devolvida integralmente",
} as const;
export const estadoVenda = (estado: string) => estadosVenda[estado as keyof typeof estadosVenda] ?? "Situação indisponível";
export const dataVenda = (data: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(data));
export const rotuloVenda = (id: string) => "Venda " + id.slice(-8).toUpperCase();
export const acoesVenda: Record<string, string> = {
  INICIAR_VENDA: "Atendimento iniciado", VINCULAR_CLIENTE: "Identificação do cliente atualizada",
  INCLUIR_ITEM: "Item adicionado", ALTERAR_ITEM: "Item alterado", REMOVER_ITEM: "Item removido",
  AJUSTAR_VENDA: "Ajuste comercial registrado", SOLICITAR_APROVACAO: "Aprovação solicitada",
  APROVAR_AJUSTE: "Ajuste aprovado", REJEITAR_AJUSTE: "Ajuste rejeitado", CONCLUIR_VENDA: "Venda concluída", CANCELAR_VENDA: "Atendimento cancelado",
  CANCELAR_CONCLUIDA: "Venda cancelada", DEVOLVER_VENDA: "Devolução registrada", INSPECIONAR_VENDA: "Inspeção registrada", EXPIRAR_VENDA: "Reserva expirada",
};
export type CabecalhoVenda = {
  id: string; caixaId: string; vendedorId: string; vendedor?: { nome: string };
  estado: string; versao: number; criadaEm: string; concluidaEm: string | null;
  cliente: Cliente | null; totalLiquido: string | null;
};
export type PagamentoVenda = { id: string; ordem: number; meio: MeioPagamento; parcelas: number | null; recebido: string; liquido: string; estornado: string; remanescente: string };
export type Inspecao = { id: string; quantidade: number; resultado: "APTO_REVENDA" | "NAO_APTO_REVENDA"; localId: string | null; localDescricao?: string | null; movimentoId?: string | null; condicao: string | null; destinacao: string | null; ocorridoEm: string; atorUsuarioId: string; atorNome?: string | null; versao: number };
export type OperacaoPos = {
  id: string; acao: string; ocorridoEm: string; justificativa: string | null; total: string; caixaId: string; atorUsuarioId: string; atorNome?: string | null; versao: number;
  itens: { id: string; itemVendaId: string; unidadeId: string | null; quantidade: number; pendente: number; valor: string; inspecoes: Inspecao[] }[];
  estornos: { id: string; meio: MeioPagamento; valor: string; pagamentoOriginalId: string }[];
};
export type DetalheVenda = VendaDetalhe & Omit<CabecalhoVenda, "totalLiquido"> & {
  troco?: string; dinheiroRecebido?: string; pagamentos?: PagamentoVenda[];
  rateios?: { itemId: string; ajusteRateado: string; liquido: string; devolvida: number; remanescente: number; valorDevolvido: string; unidades: { unidadeId: string; liquido: string }[] }[];
  posVenda?: OperacaoPos[];
  identificacaoComprovante?: { nome: string | null; documento: string; origem: "CONCLUSAO" | "CADASTRO_ATUAL" } | null;
};
export type EventoVenda = { acao: string; versao: number; atorUsuarioId: string | null; atorNome?: string | null; ocorridoEm: string; comercial?: { estadoAprovacao?: string; aprovacaoId?: string | null }; posVenda?: { total: string } };
