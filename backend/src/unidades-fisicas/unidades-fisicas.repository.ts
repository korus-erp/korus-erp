import type { AuditRepository } from '../audit/audit.repository.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';

export type UnidadeFisica = {
  conferida: boolean;
  classificacaoAtual: 'PROPRIO_LOJA' | 'PROPRIO_TERCEIRO' | null;
  localAtualId: string | null;
  id: string;
  empresaId: string;
  filialId: string;
  produtoId: string;
  imeis: string[];
  createdAt: Date;
};

export type BuscaUnidadesFisicas = {
  paraVenda?: boolean;
  imei?: string;
  produtoId?: string;
  pagina: number;
  limite: number;
};

export type PaginaUnidadesFisicas = {
  itens: (
    | UnidadeFisica
    | Pick<UnidadeFisica, 'id' | 'produtoId' | 'localAtualId' | 'imeis'>
  )[];
  total: number;
  pagina: number;
  limite: number;
};

/** Participante vinculado à transação autorizada; não abre conexão própria. */
export type UnidadesFisicasTransaction = {
  auditoria: AuditRepository;
  validarProduto(produtoId: string): Promise<void>;
  criar(produtoId: string, imeis: string[]): Promise<UnidadeFisica>;
  consultar(id: string): Promise<UnidadeFisica>;
  listar(busca: BuscaUnidadesFisicas): Promise<PaginaUnidadesFisicas>;
};

export abstract class UnidadesFisicasRepository {
  abstract transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: UnidadesFisicasTransaction) => Promise<T>,
    paraVenda?: boolean,
  ): Promise<T>;
}
