import type { UnidadeFisica } from "../../produtos/model/unidade-fisica";
import { moedaParaDecimal } from "../../../../lib/moeda.ts";

export type Classificacao = "PROPRIO_LOJA" | "PROPRIO_TERCEIRO";
export type TipoMovimento = "ENTRADA" | "SAIDA" | "AJUSTE";
export type Pagina<T> = {
  itens: T[];
  total: number;
  pagina: number;
  limite: number;
};
export type Saldo = {
  produtoId: string;
  produto: { id: string; nome: string };
  classificacao: Classificacao;
  disponivel: number;
  reservado: number;
  emTransito: number;
  localId?: string;
  local?: string;
};
export type Movimento = {
  id: string;
  produtoId: string;
  produto?: { nome: string };
  tipo: TipoMovimento;
  sentido: "AUMENTO" | "REDUCAO";
  classificacao: Classificacao;
  quantidade: number;
  localId: string | null;
  local: string | null;
  origem: string | null;
  destino: string | null;
  justificativa: string | null;
  observacao: string | null;
  ocorridoEm: string;
  atorUsuarioId: string;
  responsavel: string;
  disponivelAnterior: number;
  disponivelPosterior: number;
  unidadesIds: string[];
};
export type Diagnostico = { produtoId: string; coerente: boolean };
export type ComandoMovimento = {
  tipo: TipoMovimento;
  produtoId: string;
  classificacao: Classificacao;
  quantidade: number;
  localId?: string;
  sentido?: "AUMENTO" | "REDUCAO";
  origem?: string;
  destino?: string;
  custoUnitario?: string;
  justificativa?: string;
  observacao?: string;
  unidadesIds?: string[];
};

export const classificacoes: Record<Classificacao, string> = {
  PROPRIO_LOJA: "Próprio na loja",
  PROPRIO_TERCEIRO: "Próprio em terceiros",
};
export function unidadeElegivel(
  unidade: UnidadeFisica,
  reducao: boolean,
  classificacao: Classificacao,
  localId: string,
): boolean {
  if (unidade.reservada) return false;
  return reducao
    ? unidade.classificacaoAtual === classificacao &&
        unidade.localAtualId ===
          (classificacao === "PROPRIO_LOJA" ? localId : null)
    : unidade.classificacaoAtual === null;
}

export type MovimentoFormInput = {
  produtoId: string;
  tipo: TipoMovimento;
  sentido: "AUMENTO" | "REDUCAO";
  classificacao: Classificacao;
  quantidade: string;
  localId: string;
  unidadesIds?: string[];
  origem: string;
  destino: string;
  custo: string;
  justificativa: string;
  observacao: string;
};
export function comandoDoFormulario(
  input: MovimentoFormInput,
): ComandoMovimento {
  const custo = moedaParaDecimal(input.custo);
  if (custo.estado === "invalido") throw new Error("Custo unitário inválido.");
  const reducao =
    input.tipo === "SAIDA" ||
    (input.tipo === "AJUSTE" && input.sentido === "REDUCAO");
  return {
    tipo: input.tipo,
    produtoId: input.produtoId,
    classificacao: input.classificacao,
    quantidade: input.unidadesIds
      ? input.unidadesIds.length
      : Number(input.quantidade),
    ...(input.classificacao === "PROPRIO_LOJA"
      ? { localId: input.localId }
      : {}),
    ...(input.unidadesIds
      ? { unidadesIds: [...input.unidadesIds].sort() }
      : {}),
    ...(input.tipo === "AJUSTE"
      ? { sentido: input.sentido, justificativa: input.justificativa.trim() }
      : {}),
    ...(input.tipo !== "SAIDA" && input.origem.trim()
      ? { origem: input.origem.trim() }
      : {}),
    ...(input.tipo !== "ENTRADA" && input.destino.trim()
      ? { destino: input.destino.trim() }
      : {}),
    ...(!reducao && custo.estado === "valido"
      ? { custoUnitario: custo.decimal }
      : {}),
    ...(input.observacao.trim() ? { observacao: input.observacao.trim() } : {}),
  };
}
