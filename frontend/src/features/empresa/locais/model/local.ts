export type Local = {
  id: string;
  codigo: string;
  descricao: string;
  ativo: boolean;
  protegido: boolean;
};
export type ProdutoLocal = {
  id: string;
  nome: string;
  controleEstoque: "QUANTIDADE" | "UNIDADES";
};
export type SaldoLocal = {
  localId: string;
  produtoId: string;
  quantidade: number;
  disponivel: number;
  reservado: number;
  local: string;
  produto: string;
};
export type MovimentoLocal = {
  id: string;
  produtoId: string;
  origemLocalId: string;
  destinoLocalId: string;
  origem: string;
  destino: string;
  produto: string;
  responsavel: string;
  quantidade: number;
  ocorridoEm: string;
  movimentoOriginalId: string | null;
  observacao?: string | null;
  justificativa?: string | null;
  unidadesIds?: string[];
  origemAnterior?: number;
  origemPosterior?: number;
  destinoAnterior?: number;
  destinoPosterior?: number;
};
export type Pagina<T> = {
  itens: T[];
  total: number;
  pagina: number;
  limite: number;
};
