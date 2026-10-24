import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import type {
  ComandoReconciliacao,
  PlanoMovimentosReconciliacao,
} from './reconciliacao.js';
import type { PosicaoUnidade } from './composicao-unidades.js';
import type { AuditRepository } from '../audit/audit.repository.js';

export type DiagnosticoReconciliacao = {
  produtoId: string;
  base: string;
  coerente: boolean;
  saldo: number;
  locais: {
    id: string;
    codigo: string;
    descricao: string;
    ativo: boolean;
    quantidade: number;
  }[];
  unidades: PosicaoUnidade[];
};
export type ResultadoReconciliacao = {
  id: string;
  produtoId: string;
  anterior: number;
  posterior: number;
  diferenca: number;
  locais: {
    localId: string;
    anterior: number;
    posterior: number;
    unidadesIds: string[];
  }[];
  incluidas: string[];
  naoEncontradas: string[];
  movimentosIds: string[];
};
export abstract class ReconciliacaoRepository {
  abstract transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: ReconciliacaoTransaction) => Promise<T>,
  ): Promise<T>;
}
export type ReconciliacaoTransaction = {
  auditoria: AuditRepository;
  bloquearChave(chave: string): Promise<void>;
  buscarRepeticao(
    chave: string,
  ): Promise<{
    hash: string;
    ator: string;
    resultado: ResultadoReconciliacao;
  } | null>;
  diagnosticar(produtoId: string): Promise<DiagnosticoReconciliacao>;
  criarUnidade(produtoId: string, imeis: string[]): Promise<string>;
  posicionar(
    produtoId: string,
    ids: string[],
    localId: string | null,
  ): Promise<void>;
  ajustarLoja(
    produtoId: string,
    anterior: number,
    posterior: number,
    locais: ResultadoReconciliacao['locais'],
    justificativa: string,
    plano: PlanoMovimentosReconciliacao,
    reconciliacaoId: string,
  ): Promise<string[]>;
  registrar(
    produtoId: string,
    comando: ComandoReconciliacao,
    hash: string,
    resultado: ResultadoReconciliacao,
  ): Promise<void>;
};
