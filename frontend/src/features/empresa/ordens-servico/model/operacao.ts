import type { MeioPagamento } from "./documentos";

type Versionado = { chaveIdempotencia: string; numeroVersao: number };
export type ComandoOs =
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
