import { cpfValido } from "../../../../lib/documentos-br";
import { isUuid } from "../../model/identifiers";

export const situacoes = ["RECEBIDA", "EM_DIAGNOSTICO", "AGUARDANDO_DECISAO", "AUTORIZADA", "EM_EXECUCAO", "EM_TERCEIRO", "PRONTA_PARA_RETIRADA", "RECUSADA_AGUARDANDO_RETIRADA", "ENCERRADA"] as const;
export type Situacao = (typeof situacoes)[number];
export const situacaoTexto: Record<Situacao, string> = {
  RECEBIDA: "Recebida", EM_DIAGNOSTICO: "Em diagnóstico", AGUARDANDO_DECISAO: "Aguardando decisão do cliente", AUTORIZADA: "Autorizada", EM_EXECUCAO: "Em execução", EM_TERCEIRO: "Em terceiro", PRONTA_PARA_RETIRADA: "Pronta para retirada", RECUSADA_AGUARDANDO_RETIRADA: "Recusada, aguardando retirada", ENCERRADA: "Encerrada",
};
export const custodiaTexto = {
  RECEBIMENTO_FILIAL: "Aparelho recebido na filial",
  SAIDA_TERCEIRO: "Aparelho enviado ao prestador",
  RETORNO_FILIAL: "Aparelho retornou à filial",
  ENTREGA_CLIENTE: "Aparelho entregue ao cliente",
} as const;
export const propostaSituacaoTexto = {
  RASCUNHO: "Rascunho", AGUARDANDO_DECISAO: "Aguardando decisão do cliente", AUTORIZADA: "Autorizada", RECUSADA: "Recusada", SUBSTITUIDA: "Substituída",
} as const;
export const motivoEncerramentoTexto = { REPARO_REALIZADO: "Reparo realizado", ORCAMENTO_RECUSADO: "Orçamento recusado" } as const;
export function rotuloMotivoEncerramento(motivo: string): string { return motivo in motivoEncerramentoTexto ? motivoEncerramentoTexto[motivo as keyof typeof motivoEncerramentoTexto] : "Motivo de encerramento não reconhecido"; }
export function rotuloCustodia(tipo: string): string { return tipo in custodiaTexto ? custodiaTexto[tipo as keyof typeof custodiaTexto] : "Evento de custódia não reconhecido"; }
export function rotuloProposta(situacao: string): string { return situacao in propostaSituacaoTexto ? propostaSituacaoTexto[situacao as keyof typeof propostaSituacaoTexto] : "Situação da proposta não reconhecida"; }
export type Resumo = { id: string; empresaId: string; filialId: string; situacao: Situacao; motivoEncerramento: string | null; criadaEm: string; atualizadaEm: string; cliente: { nome: string }; aparelho: { marca: string | null; modelo: string | null }; propostaVigente: { id: string; numeroVersao: number; situacao: string; valorTotal: string } | null };
export type Terceirizacao = { id: string; escopo: string; prestadorAcordado: string | null };
export type Proposta = { terceirizacoes?: Terceirizacao[] | null; id: string; osId: string; numeroVersao: number; situacao: string; tipo: "ORCAMENTO" | "PRECO_ACORDADO"; diagnostico: string; itens: { descricao: string; quantidade: number; valorUnitario: string }[]; valorTotal: string; taxaDiagnostico?: { valor: string; autorizadaPreviamente: boolean } | null; condicoes: string | null; condicoesGarantia: string | null; criadaEm: string };
export type Recibo = { versao: number; conteudo: unknown; geradoEm: string };
export type Conclusao = { numeroVersao: number; resultadoTecnico: string; condicaoFinal: string; concluidaEm: string; concluidaPor: string };
export const vigenciaGarantiaTexto = { VIGENTE: "Vigente", VENCIDA: "Vencida", INDETERMINAVEL: "Vigência indeterminável" };
export type VigenciaGarantia = keyof typeof vigenciaGarantiaTexto;
export type DecisaoGarantia = { resultado: "COBERTA" | "NEGADA"; diagnostico: string; justificativa: string; servicosCobertos: string | null; decididaEm: string; decididaPor: string };
export type RetornoGarantia = { origemId: string; raizId: string; entregante: string; titularidadeDivergente: boolean; vigencia: VigenciaGarantia; decisao: DecisaoGarantia | null };
export const eventoFinanceiroTexto = {
  CONSENTIR_DIAGNOSTICO: "Consentimento para taxa de diagnóstico",
  REVOGAR_DIAGNOSTICO: "Revogação do consentimento",
  REDUZIR_DIAGNOSTICO: "Redução ou dispensa da taxa de diagnóstico",
  AJUSTAR_VALOR_SERVICO: "Redução comercial do valor do serviço",
  DEFINIR_SERVICO_NA_RECUSA: "Valor de serviços autorizados antes da recusa",
  DEVOLVER_PAGAMENTO: "Devolução efetiva ao cliente",
  RETIFICAR_PAGAMENTO: "Retificação de recebimento",
  EXCECAO_RETIRADA: "Retirada autorizada com saldo pendente",
};
export type EventoFinanceiro = {
  id: string; tipo: keyof typeof eventoFinanceiroTexto; ocorridoEm: string; atorUsuarioId: string;
  valor: string | null; pagamentoId: string | null; movimentoId: string | null;
  dados: { motivo?: string; clienteIdentificacao?: string; textoApresentado?: string; caixaId?: string };
};
export function taxaDiagnosticoAtiva(eventos: EventoFinanceiro[] = []) {
  return eventos.findLast(evento => ["CONSENTIR_DIAGNOSTICO", "REVOGAR_DIAGNOSTICO", "REDUZIR_DIAGNOSTICO"].includes(evento.tipo))?.valor ?? null;
}
export type Garantia = { propostaId: string; termos: string | null; inicioEm: string | null; prazoDias?: number; vigencia?: VigenciaGarantia };
export type Retirada = { recebedorIdentificacao: string; entregueEm: string; entreguePor: string };
export type Detalhe = Omit<Resumo, "cliente" | "aparelho"> & { tecnicoUsuarioId?: string | null; cliente: { cpf: string; nome: string; telefone: string }; aparelho: { marca: string | null; modelo: string | null; cor: string | null; identificadores: { tipo: "IMEI" | "SERIAL"; valor: string }[] }; defeitoRelatado: string; checklistEstruturaVersao: number; checklist: { item: string; condicao: string; observacao: string | null }[]; custodia: { tipo: string; observacao: string | null; ocorridoEm: string }[]; conclusao: Conclusao | null; garantia: Garantia | null; retornoGarantia?: RetornoGarantia; retornosGarantia?: { id: string; criadaEm: string }[]; eventosFinanceiros?: EventoFinanceiro[]; retirada: Retirada | null; recibo: Recibo | null; propostas: Proposta[]; propostaVigente: Proposta | null; recibos: Recibo[] };
export type Pagina = { itens: Resumo[]; total: number; pagina: number; limite: number };
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string";
const uuid = (v: unknown): v is string => str(v) && isUuid(v);
const nullable = (v: unknown): v is string | null => v === null || str(v);
const date = (v: unknown): v is string => str(v) && !Number.isNaN(Date.parse(v));
const situacao = (v: unknown): v is Situacao => situacoes.includes(v as Situacao);
export function isResumo(v: unknown): v is Resumo {
  if (!obj(v) || !obj(v.cliente) || !obj(v.aparelho)) return false;
  return uuid(v.id) && uuid(v.empresaId) && uuid(v.filialId) && situacao(v.situacao) && nullable(v.motivoEncerramento) && date(v.criadaEm) && date(v.atualizadaEm) && str(v.cliente.nome) && nullable(v.aparelho.marca) && nullable(v.aparelho.modelo) && (v.propostaVigente === null || (obj(v.propostaVigente) && uuid(v.propostaVigente.id) && Number.isInteger(v.propostaVigente.numeroVersao) && str(v.propostaVigente.situacao) && str(v.propostaVigente.valorTotal) && dinheiroValido(v.propostaVigente.valorTotal)));
}
export function isPagina(v: unknown): v is Pagina {
  return obj(v) && Array.isArray(v.itens) && v.itens.every(isResumo) && Number.isSafeInteger(v.total) && (v.total as number) >= 0 && Number.isSafeInteger(v.pagina) && (v.pagina as number) >= 1 && Number.isSafeInteger(v.limite) && (v.limite as number) >= 1;
}
export function isProposta(v: unknown): v is Proposta {
  return obj(v) && (v.terceirizacoes === undefined || v.terceirizacoes === null || (Array.isArray(v.terceirizacoes) && v.terceirizacoes.every(t => obj(t) && uuid(t.id) && str(t.escopo) && nullable(t.prestadorAcordado)))) && uuid(v.id) && uuid(v.osId) && Number.isSafeInteger(v.numeroVersao) && str(v.situacao) && (v.tipo === "ORCAMENTO" || v.tipo === "PRECO_ACORDADO") && str(v.diagnostico) && Array.isArray(v.itens) && v.itens.every((i: unknown) => obj(i) && str(i.descricao) && Number.isSafeInteger(i.quantidade) && str(i.valorUnitario) && dinheiroValido(i.valorUnitario)) && str(v.valorTotal) && dinheiroValido(v.valorTotal) && nullable(v.condicoes) && nullable(v.condicoesGarantia) && date(v.criadaEm);
}
export function isRecibo(v: unknown): v is Recibo {
  return obj(v) && Number.isSafeInteger(v.versao) && (v.versao as number) >= 1 && date(v.geradoEm) && v.conteudo !== undefined;
}
export function isConclusao(v: unknown): v is Conclusao {
  return obj(v) && Number.isSafeInteger(v.numeroVersao) && str(v.resultadoTecnico) && str(v.condicaoFinal) && date(v.concluidaEm) && uuid(v.concluidaPor);
}
export function isGarantia(v: unknown): v is Garantia {
  return obj(v) && uuid(v.propostaId) && nullable(v.termos) && (v.inicioEm === null || date(v.inicioEm)) &&
    (v.prazoDias === undefined || (typeof v.prazoDias === "number" && Number.isSafeInteger(v.prazoDias) && v.prazoDias > 0)) &&
    (v.vigencia === undefined || isVigenciaGarantia(v.vigencia));
}
const isVigenciaGarantia = (v: unknown): v is VigenciaGarantia => str(v) && Object.hasOwn(vigenciaGarantiaTexto, v);
function isRetornoGarantia(v: unknown): v is RetornoGarantia {
  if (!obj(v) || !uuid(v.origemId) || !uuid(v.raizId) || !str(v.entregante) || typeof v.titularidadeDivergente !== "boolean" || !isVigenciaGarantia(v.vigencia)) return false;
  const decisao = v.decisao;
  return decisao === null || (obj(decisao) && (decisao.resultado === "COBERTA" || decisao.resultado === "NEGADA") && str(decisao.diagnostico) && str(decisao.justificativa) && nullable(decisao.servicosCobertos) && uuid(decisao.decididaPor) && date(decisao.decididaEm));
}
export function isRetirada(v: unknown): v is Retirada {
  return obj(v) && str(v.recebedorIdentificacao) && date(v.entregueEm) && uuid(v.entreguePor);
}
export function isDetalhe(v: unknown): v is Detalhe {
  if (obj(v) && ((v.retornoGarantia !== undefined && !isRetornoGarantia(v.retornoGarantia)) ||
    (v.retornosGarantia !== undefined && (!Array.isArray(v.retornosGarantia) || !v.retornosGarantia.every(r => obj(r) && uuid(r.id) && date(r.criadaEm)))))) return false;
  if (obj(v) && v.eventosFinanceiros !== undefined && (!Array.isArray(v.eventosFinanceiros) || !v.eventosFinanceiros.every(isEventoFinanceiro))) return false;
  if (!obj(v) || !isResumo({ ...v, cliente: obj(v.cliente) ? { nome: v.cliente.nome } : null, aparelho: obj(v.aparelho) ? { marca: v.aparelho.marca, modelo: v.aparelho.modelo } : null, propostaVigente: v.propostaVigente === null || !obj(v.propostaVigente) ? v.propostaVigente : { id: v.propostaVigente.id, numeroVersao: v.propostaVigente.numeroVersao, situacao: v.propostaVigente.situacao, valorTotal: v.propostaVigente.valorTotal } })) return false;
  const c = v.cliente as Record<string, unknown>, a = v.aparelho as Record<string, unknown>;
  return (v.tecnicoUsuarioId === undefined || v.tecnicoUsuarioId === null || uuid(v.tecnicoUsuarioId)) && str(c.cpf) && str(c.telefone) && nullable(a.cor) && Array.isArray(a.identificadores) && a.identificadores.every((i: unknown) => obj(i) && (i.tipo === "IMEI" || i.tipo === "SERIAL") && str(i.valor)) && str(v.defeitoRelatado) && Number.isInteger(v.checklistEstruturaVersao) && Array.isArray(v.checklist) && v.checklist.every((i: unknown) => obj(i) && str(i.item) && str(i.condicao) && nullable(i.observacao)) && Array.isArray(v.custodia) && v.custodia.every((i: unknown) => obj(i) && str(i.tipo) && nullable(i.observacao) && date(i.ocorridoEm)) && (v.conclusao === null || isConclusao(v.conclusao)) && (v.garantia === null || isGarantia(v.garantia)) && (v.retirada === null || isRetirada(v.retirada)) && (v.recibo === null || isRecibo(v.recibo)) && Array.isArray(v.propostas) && v.propostas.every(isProposta) && (v.propostaVigente === null || isProposta(v.propostaVigente)) && Array.isArray(v.recibos) && v.recibos.every(isRecibo);
}
function isEventoFinanceiro(v: unknown): v is EventoFinanceiro {
  return obj(v) && uuid(v.id) && str(v.tipo) && Object.hasOwn(eventoFinanceiroTexto, v.tipo) && date(v.ocorridoEm) && uuid(v.atorUsuarioId) &&
    (v.valor === null || (str(v.valor) && dinheiroValido(v.valor))) && (v.pagamentoId === null || uuid(v.pagamentoId)) && (v.movimentoId === null || uuid(v.movimentoId)) &&
    obj(v.dados) && [v.dados.motivo, v.dados.clienteIdentificacao, v.dados.textoApresentado, v.dados.caixaId].every(campo => campo === undefined || str(campo));
}
export type Recepcao = { chaveIdempotencia: string; cliente: { cpf: string; nome: string; telefone: string }; aparelho: { marca: string | null; modelo: string | null; cor: string | null; identificadores: { tipo: "IMEI" | "SERIAL"; valor: string }[] }; defeitoRelatado: string; checklist: { item: string; condicao: string; observacao: string | null }[]; osOrigemGarantiaId?: string; aparelhoConferido?: boolean; entreganteIdentificacao?: string; titularidadeDivergente?: boolean };
export type PropostaInput = { terceirizacoes?: { id: string; escopo: string; prestadorAcordado?: string | null }[]; chaveIdempotencia: string; tipo: "ORCAMENTO" | "PRECO_ACORDADO"; diagnostico: string; incluirTaxaDiagnostico?: true; condicoes?: string; condicoesGarantia?: string; itens?: { descricao: string; quantidade: number; valorUnitario: string }[]; valorTotal?: string };
export { cpfValido };
export const telefoneValido = (v: string) => /^[1-9]\d{9,10}$/.test(v.replace(/\D/g, ""));
export const dinheiroValido = (v: string) => /^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(v);
export function imeiValido(value: string): boolean {
  const digits = value.trim();
  if (!/^\d{15}$/.test(digits)) return false;
  let total = 0;
  for (let i = 0; i < digits.length; i++) { let digit = Number(digits[i]); if (i % 2 === 1) { digit *= 2; if (digit > 9) digit -= 9; } total += digit; }
  return total % 10 === 0;
}
export function validarRecepcao(v: Recepcao): string | null {
  if (v.osOrigemGarantiaId && (!uuid(v.osOrigemGarantiaId) || v.aparelhoConferido !== true || !v.entreganteIdentificacao?.trim())) return "Identifique o entregante e confirme a conferência do aparelho.";
  if (!cpfValido(v.cliente.cpf)) return "Informe um CPF válido.";
  if (!v.cliente.nome.trim() || v.cliente.nome.trim().length > 120) return "Informe o nome do cliente (até 120 caracteres).";
  if (!telefoneValido(v.cliente.telefone)) return "Informe telefone com DDD e 10 ou 11 dígitos.";
  if (!v.aparelho.marca?.trim() && !v.aparelho.modelo?.trim() && !v.aparelho.identificadores.length) return "Informe marca, modelo ou identificador do aparelho.";
  if ([v.aparelho.marca, v.aparelho.modelo].some(x => x && x.length > 60) || (v.aparelho.cor?.length ?? 0) > 40) return "Confira os dados do aparelho.";
  if (!v.defeitoRelatado.trim() || v.defeitoRelatado.length > 1000) return "Descreva o defeito (até 1000 caracteres).";
  if (!v.checklist.length || v.checklist.length > 50 || v.checklist.some(i => !i.item.trim() || !i.condicao.trim() || i.item.length > 100 || i.condicao.length > 100 || (i.observacao?.length ?? 0) > 500)) return "Preencha de 1 a 50 itens do checklist, com item e condição.";
  if (v.aparelho.identificadores.length > 5 || v.aparelho.identificadores.some(i => !i.valor.trim() || (i.tipo === "SERIAL" && i.valor.length > 100) || (i.tipo === "IMEI" && !imeiValido(i.valor)))) return "Confira os identificadores do aparelho.";
  return null;
}
export function validarProposta(v: PropostaInput): string | null {
  if (v.terceirizacoes && (v.terceirizacoes.length > 100 || v.terceirizacoes.some(t => !isUuid(t.id) || !t.escopo.trim() || t.escopo.length > 2000 || (t.prestadorAcordado?.length ?? 0) > 500))) return "Confira os escopos e prestadores da terceirização.";
  if (!v.diagnostico.trim() || v.diagnostico.length > 2000) return "Informe o diagnóstico (até 2000 caracteres).";
  if ((v.condicoes?.length ?? 0) > 2000 || (v.condicoesGarantia?.length ?? 0) > 1000) return "Confira as condições informadas.";
  if (v.tipo === "ORCAMENTO") {
    if (v.valorTotal !== undefined || !v.itens?.length || v.itens.length > 100 || v.itens.some(i => !i.descricao.trim() || i.descricao.length > 500 || !Number.isSafeInteger(i.quantidade) || i.quantidade < 1 || i.quantidade > 2147483647 || !dinheiroValido(i.valorUnitario))) return "Preencha os itens do orçamento, sem informar valor total.";
  } else if (v.itens !== undefined || !dinheiroValido(v.valorTotal ?? "")) return "Informe o valor total do preço acordado, sem itens.";
  return null;
}
export const formatarData = (v: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(v));
const formatoDocumento = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
export function formatarDataDocumento(v: string | Date): string {
  const data = typeof v === "string" ? new Date(v) : v;
  return Number.isNaN(data.getTime()) ? "Data indisponível" : formatoDocumento.format(data).replace(",", "");
}
