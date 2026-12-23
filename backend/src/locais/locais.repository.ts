import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { ComposicaoUnidadesTransaction } from '../estoque/composicao-unidades.js';
import type { TransferenciaLocal } from './local.js';

export type Local = {
  id: string;
  codigo: string;
  descricao: string;
  ativo: boolean;
  protegido: boolean;
};
export type BuscaLocais = {
  busca?: string;
  ativo?: boolean;
  pagina: number;
  limite: number;
};
export type BuscaLocalEstoque = {
  paraVenda?: boolean;
  produtoId?: string;
  localId?: string;
  pagina: number;
  limite: number;
};
export type MovimentoLocal = {
  unidadesIds: string[];
  id: string;
  produtoId: string;
  origemLocalId: string;
  destinoLocalId: string;
  quantidade: number;
  movimentoOriginalId: string | null;
  justificativa: string | null;
  observacao: string | null;
  atorUsuarioId: string;
  ocorridoEm: Date;
  origemAnterior: number;
  origemPosterior: number;
  destinoAnterior: number;
  destinoPosterior: number;
  hashConteudo: string;
};
export type SaldoLocal = {
  disponivel?: number;
  reservado?: number;
  localId: string;
  produtoId: string;
  quantidade: number;
  local: string;
  produto: string;
};
export type Pagina<T> = {
  itens: T[];
  total: number;
  pagina: number;
  limite: number;
};
export type LocaisTransaction = {
  unidades: ComposicaoUnidadesTransaction;
  auditoria: AuditRepository;
  bloquearCatalogo(): Promise<void>;
  listar(busca: BuscaLocais): Promise<Pagina<Local>>;
  criar(dados: { codigo: string; descricao: string }): Promise<Local | null>;
  bloquearLocal(id: string): Promise<Local>;
  editar(
    id: string,
    dados: { descricao?: string; ativo?: boolean },
  ): Promise<Local>;
  temSaldo(id: string): Promise<boolean>;
  listarSaldos(busca: BuscaLocalEstoque): Promise<Pagina<SaldoLocal>>;
  listarMovimentos(busca: BuscaLocalEstoque): Promise<
    Pagina<
      MovimentoLocal & {
        origem: string;
        destino: string;
        produto: string;
        responsavel: string;
      }
    >
  >;
  bloquearChave(chave: string): Promise<void>;
  buscarRepeticao(chave: string): Promise<MovimentoLocal | null>;
  validarProduto(id: string): Promise<void>;
  validarCorrecao(id: string, produtoId: string): Promise<void>;
  saldoParaAtualizacao(produtoId: string, localId: string): Promise<number>;
  atualizarSaldo(
    produtoId: string,
    localId: string,
    quantidade: number,
  ): Promise<void>;
  registrar(
    comando: TransferenciaLocal,
    hash: string,
    saldos: {
      origemAnterior: number;
      origemPosterior: number;
      destinoAnterior: number;
      destinoPosterior: number;
    },
  ): Promise<MovimentoLocal>;
};
export abstract class LocaisRepository {
  abstract transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: LocaisTransaction) => Promise<T>,
    paraVenda?: boolean,
  ): Promise<T>;
}
