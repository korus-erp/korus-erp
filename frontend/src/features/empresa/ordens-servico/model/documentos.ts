import { isUuid } from "../../model/identifiers";
import { dinheiroValido, type Detalhe, type Recibo } from "./os";

export const documentos = ["recebimento", "evolucao", "garantia"] as const;
export type DocumentoTipo = (typeof documentos)[number];

export const documentoTexto: Record<DocumentoTipo, string> = {
  recebimento: "Comprovante de recebimento",
  evolucao: "Comprovante de evolução",
  garantia: "Recibo de garantia",
};

export function isDocumentoTipo(value: string): value is DocumentoTipo {
  return (documentos as readonly string[]).includes(value);
}

export function documentoPath(osId: string, documento: DocumentoTipo): string {
  return `/documentos/ordens-servico/${encodeURIComponent(osId)}/${documento}`;
}

export type ConferenciaPeca = {
  id: string;
  ocorridoEm: string;
  quantidade: number;
  unidadesIds: string[];
  condicao: "APTA" | "INAPTA";
  localId: string | null;
  observacao: string | null;
};

export type EstornoPeca = {
  id: string;
  ocorridoEm: string;
  motivo: string;
  quantidade: number;
  unidadesIds: string[];
  quantidadeDevolvida: number;
  quantidadeInapta: number;
  quantidadePendente: number;
  totalConferencias: number;
  conferencias: ConferenciaPeca[];
};

export type HistoricoPeca = { produtoId: string; unidadesIds: string[]; totalEstornos: number; estornos: EstornoPeca[] };

export type ItemPecaDocumento = {
  usoId: string;
  numeroVersao: number;
  ocorridoEm: string;
  produtoNome: string;
  localDescricao: string;
  quantidadeAplicada: number;
  quantidadeEstornada: number;
  quantidadeDevolvida: number;
  quantidadeInapta: number;
  quantidadePendente: number;
  historico?: HistoricoPeca;
};

export type ResumoPecas = {
  quantidadeUtilizada: number;
  quantidadeEstornada: number;
  quantidadeAplicada: number;
  quantidadeDevolvida: number;
  quantidadeInapta: number;
  quantidadePendente: number;
};

export type PaginaPecas = {
  itens: ItemPecaDocumento[];
  resumo: ResumoPecas;
  total: number;
  pagina: number;
  limite: number;
  limiteHistorico: number;
};

export type PecasDocumento = PaginaPecas & { parcial: boolean };

export const meiosPagamento = ["DINHEIRO", "PIX", "CARTAO_DEBITO", "CARTAO_CREDITO"] as const;
export type MeioPagamento = (typeof meiosPagamento)[number];

export type Pagamento = {
  id?: string;
  caixaId?: string;
  meio: MeioPagamento;
  valor: string;
  ocorridoEm: string;
};

export type Pagamentos = {
  valorADevolver?: string | null;
  taxaDevida?: string;
  valorServico?: string;
  limiteServicoRecusa?: string;
  pendenteDiscriminacao?: boolean;
  pagamentos: Pagamento[];
  valorTotal: string | null;
  totalPago: string;
  saldoRestante: string | null;
};

export const meioPagamentoTexto: Record<MeioPagamento, string> = {
  DINHEIRO: "Dinheiro",
  PIX: "Pix",
  CARTAO_DEBITO: "Cartão de débito",
  CARTAO_CREDITO: "Cartão de crédito",
};

export const decisaoTipoTexto = { AUTORIZADA: "Autorizada", RECUSADA: "Recusada" } as const;
export const decisaoOrigemTexto = { PRESENCIAL: "Presencial", LINK: "Link" } as const;
export const rotuloDecisaoTipo = (value: string | undefined) => value && value in decisaoTipoTexto ? decisaoTipoTexto[value as keyof typeof decisaoTipoTexto] : "Não informada";
export const rotuloDecisaoOrigem = (value: string | undefined) => value && value in decisaoOrigemTexto ? decisaoOrigemTexto[value as keyof typeof decisaoOrigemTexto] : "Não informada";

const obj = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const str = (value: unknown): value is string => typeof value === "string";
const num = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;
const date = (value: unknown): value is string =>
  str(value) && !Number.isNaN(Date.parse(value));
const dinheiroAgregado = (valor: unknown): valor is string => str(valor) && /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(valor);
const nullableMoney = (value: unknown): value is string | null =>
  value === null || dinheiroAgregado(value);
const uuid = (value: unknown): value is string => str(value) && isUuid(value);
const unidadesValidas = (value: unknown) => Array.isArray(value) && value.every(uuid);

function isHistoricoPeca(value: unknown): value is HistoricoPeca {
  return obj(value) && uuid(value.produtoId) && unidadesValidas(value.unidadesIds) &&
    num(value.totalEstornos) && Array.isArray(value.estornos) && value.estornos.every(estorno =>
      obj(estorno) && uuid(estorno.id) && date(estorno.ocorridoEm) && str(estorno.motivo) &&
      num(estorno.quantidade) && unidadesValidas(estorno.unidadesIds) &&
      num(estorno.quantidadeDevolvida) && num(estorno.quantidadeInapta) && num(estorno.quantidadePendente) &&
      num(estorno.totalConferencias) && Array.isArray(estorno.conferencias) && estorno.conferencias.every(conferencia =>
        obj(conferencia) && uuid(conferencia.id) && date(conferencia.ocorridoEm) &&
        num(conferencia.quantidade) && unidadesValidas(conferencia.unidadesIds) &&
        (conferencia.condicao === "APTA" ? uuid(conferencia.localId) : conferencia.condicao === "INAPTA" && conferencia.localId === null) &&
        (conferencia.observacao === null || str(conferencia.observacao)),
      ),
    );
}

function isResumoPecas(value: unknown): value is ResumoPecas {
  return (
    obj(value) &&
    num(value.quantidadeUtilizada) &&
    num(value.quantidadeEstornada) &&
    num(value.quantidadeAplicada) &&
    num(value.quantidadeDevolvida) &&
    num(value.quantidadeInapta) &&
    num(value.quantidadePendente)
  );
}

export function isPaginaPecas(value: unknown): value is PaginaPecas {
  if (!obj(value) || !Array.isArray(value.itens) || !isResumoPecas(value.resumo)) {
    return false;
  }
  return (
    value.itens.every(
      (item: unknown) =>
        obj(item) &&
        str(item.usoId) &&
        isUuid(item.usoId) &&
        Number.isSafeInteger(item.numeroVersao) &&
        date(item.ocorridoEm) &&
        str(item.produtoNome) &&
        str(item.localDescricao) &&
        num(item.quantidadeAplicada) &&
        num(item.quantidadeEstornada) &&
        num(item.quantidadeDevolvida) &&
        num(item.quantidadeInapta) &&
        num(item.quantidadePendente) &&
        (item.historico === undefined || isHistoricoPeca(item.historico)),
    ) &&
    num(value.total) &&
    num(value.pagina) &&
    num(value.limite) &&
    num(value.limiteHistorico)
  );
}

export function isPagamentos(value: unknown): value is Pagamentos {
  return (
    obj(value) &&
    Array.isArray(value.pagamentos) &&
    value.pagamentos.every(
      (pagamento: unknown) =>
        obj(pagamento) &&
        (pagamento.id === undefined || (str(pagamento.id) && isUuid(pagamento.id))) &&
        (pagamento.caixaId === undefined || (str(pagamento.caixaId) && isUuid(pagamento.caixaId))) &&
        meiosPagamento.includes(pagamento.meio as MeioPagamento) &&
        str(pagamento.valor) &&
        dinheiroValido(pagamento.valor) &&
        date(pagamento.ocorridoEm),
    ) &&
    (value.valorADevolver === undefined || nullableMoney(value.valorADevolver)) &&
    [value.taxaDevida, value.valorServico, value.limiteServicoRecusa].every(campo => campo === undefined || (str(campo) && dinheiroValido(campo))) &&
    (value.pendenteDiscriminacao === undefined || typeof value.pendenteDiscriminacao === "boolean") &&
    nullableMoney(value.valorTotal) &&
    dinheiroAgregado(value.totalPago) &&
    nullableMoney(value.saldoRestante)
  );
}

export type PecaAplicadaRecibo = {
  usoId?: string;
  produtoId?: string;
  numeroVersao?: number;
  quantidadeAplicada?: number;
};

export type ConteudoRecibo = {
  situacao?: string;
  cliente?: { cpf?: string; nome?: string; telefone?: string };
  aparelho?: {
    marca?: string | null;
    modelo?: string | null;
    cor?: string | null;
    identificadores?: { tipo?: string; valor?: string }[];
  };
  defeitoRelatado?: string;
  checklist?: { item?: string; condicao?: string; observacao?: string | null }[];
  custodiaAbertaEm?: string;
  proposta?: {
    numeroVersao?: number;
    tipo?: string;
    diagnostico?: string;
    itens?: { descricao?: string; quantidade?: number; valorUnitario?: string }[];
    valorTotal?: string;
    condicoes?: string | null;
    condicoesGarantia?: string | null;
    taxaDiagnostico?: { valor?: string; autorizadaPreviamente?: boolean } | null;
  };
  decisao?: {
    tipo?: string;
    origem?: string;
    numeroVersao?: number;
    decididaEm?: string;
  };
  conclusao?: {
    numeroVersao?: number;
    resultadoTecnico?: string;
    condicaoFinal?: string;
    concluidaEm?: string;
    pecasAplicadas?: PecaAplicadaRecibo[];
  };
  garantia?: { propostaId?: string; termos?: string | null; inicioEm?: string | null };
  retirada?: {
    recebedorIdentificacao?: string;
    entregueEm?: string;
    entreguePor?: string;
    custodiaEventoId?: string;
  };
  motivoEncerramento?: string;
};

export function conteudoRecibo(recibo: Recibo | null | undefined): ConteudoRecibo {
  return recibo && obj(recibo.conteudo) ? (recibo.conteudo as ConteudoRecibo) : {};
}

export function reciboV1(detalhe: Detalhe): Recibo | null {
  return detalhe.recibos.find((recibo) => recibo.versao === 1) ?? null;
}

export function identificacaoHistoricaGarantia(detalhe: Detalhe, reciboFinal: Recibo) {
  const final = conteudoRecibo(reciboFinal);
  const entrada = conteudoRecibo(reciboV1(detalhe));
  const dadosDaEntrada: string[] = [];
  if (!final.cliente && entrada.cliente) dadosDaEntrada.push("cliente");
  if (!final.aparelho && entrada.aparelho) dadosDaEntrada.push("aparelho");
  return {
    cliente: final.cliente ?? entrada.cliente,
    aparelho: final.aparelho ?? entrada.aparelho,
    dadosDaEntrada,
  };
}

export function reciboConclusao(detalhe: Detalhe): Recibo | null {
  const recibos = [...detalhe.recibos].sort((a, b) => a.versao - b.versao);
  for (let index = recibos.length - 1; index >= 0; index -= 1) {
    const recibo = recibos[index];
    if (conteudoRecibo(recibo).conclusao) return recibo;
  }
  return null;
}

export function reciboGarantia(detalhe: Detalhe): Recibo | null {
  const recibos = [...detalhe.recibos].sort((a, b) => a.versao - b.versao);
  for (let index = recibos.length - 1; index >= 0; index -= 1) {
    const recibo = recibos[index];
    const conteudo = conteudoRecibo(recibo);
    if (conteudo.conclusao && conteudo.retirada && conteudo.garantia && conteudo.garantia.inicioEm) return recibo;
  }
  return null;
}

export function podeEmitirGarantia(detalhe: Detalhe): boolean {
  const recibo = reciboGarantia(detalhe);
  return (
    detalhe.situacao === "ENCERRADA" &&
    detalhe.motivoEncerramento === "REPARO_REALIZADO" &&
    !!detalhe.conclusao &&
    !!detalhe.retirada &&
    !!detalhe.garantia &&
    !!detalhe.garantia.inicioEm &&
    !!recibo &&
    !!conteudoRecibo(recibo).garantia?.inicioEm
  );
}

export function pecasAplicadasDoRecibo(recibo: Recibo | null): PecaAplicadaRecibo[] {
  return conteudoRecibo(recibo).conclusao?.pecasAplicadas ?? [];
}

export function nomePeca(
  pecas: PaginaPecas | null,
  usoId: string,
): { nome: string; local: string | null; ocorridoEm: string | null } {
  const item = pecas?.itens.find((peca) => peca.usoId === usoId);
  return item
    ? { nome: item.produtoNome, local: item.localDescricao || null, ocorridoEm: item.ocorridoEm }
    : { nome: "Nome não preservado no recibo", local: null, ocorridoEm: null };
}
