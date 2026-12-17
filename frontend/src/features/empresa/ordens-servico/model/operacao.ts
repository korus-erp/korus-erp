import type { MeioPagamento } from "./documentos";

type Versionado = { chaveIdempotencia: string; numeroVersao: number };
type CorrecaoPeca = { chaveIdempotencia: string; quantidade: number; unidadesIds?: string[] };

export type ComandoCorrecaoPeca =
  | { tipo: "estorno-peca"; referenciaId: string; input: CorrecaoPeca & { motivo: string } }
  | { tipo: "conferencia-peca"; referenciaId: string; input: CorrecaoPeca & (
    { condicao: "APTA"; localId: string; observacao?: string } |
    { condicao: "INAPTA"; observacao: string }
  ) };

export function caminhoCorrecaoPeca(tipo: ComandoCorrecaoPeca["tipo"], referenciaId: string) {
  const referencia = encodeURIComponent(referenciaId);
  return tipo === "estorno-peca" ? `pecas/${referencia}/estornos` : `pecas/estornos/${referencia}/conferencias`;
}

export function unidadesRestantes(originais: string[], processadas: string[], saldo: number) {
  if (!originais.length) return null;
  const excluidas = new Set(processadas);
  const restantes = originais.filter(id => !excluidas.has(id));
  return restantes.length === saldo ? restantes : [];
}

export function quantidadeCorrecaoValida(quantidade: number, saldo: number) {
  return Number.isInteger(quantidade) && quantidade >= 1 && quantidade <= saldo;
}

export type ComandoOs =
  | ComandoCorrecaoPeca
  | { tipo: "tecnico"; input: { usuarioId: string } }
  | { tipo: "diagnostico/iniciar" | "execucao/iniciar"; input: Record<string, never> }
  | { tipo: "custodia/saida-terceiro"; input: { numeroVersao: number; terceirizacaoId: string; observacao: string } }
  | { tipo: "custodia/retorno-filial"; input: { observacao: string } }
  | { tipo: "pecas"; input: Versionado & { produtoId: string; localId: string; quantidade: number; unidadesIds?: string[] } }
  | { tipo: "pagamentos"; input: Versionado & { caixaId: string; meio: MeioPagamento; valor: string } }
  | { tipo: "execucao/concluir"; input: Versionado & { resultadoTecnico: string; condicaoFinal: string } }
  | { tipo: "retirada"; input: { chaveIdempotencia: string; recebedorIdentificacao: string } }
  | { tipo: "decisoes/presencial"; input: Versionado & { tipo: "AUTORIZADA" | "RECUSADA"; clienteIdentificacao: string; referenciaManifestacao: string } };

export const comandosOs = ["tecnico", "diagnostico/iniciar", "execucao/iniciar", "custodia/saida-terceiro", "custodia/retorno-filial", "pecas", "pagamentos", "execucao/concluir", "retirada", "decisoes/presencial"] as const;
export type CaixaAberto = { id: string; estado: "ABERTO"; abertaEm: string };
