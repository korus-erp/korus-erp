import type { AuditRepository } from '../audit/audit.repository.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';

export type Categoria = {
  id: string;
  empresaId: string;
  nome: string;
  createdAt: Date;
  updatedAt: Date;
};
export type BuscaCategorias = {
  busca?: string;
  pagina: number;
  limite: number;
};
export type PaginaCategorias = {
  itens: Categoria[];
  total: number;
  pagina: number;
  limite: number;
};
export type CategoriasTransaction = {
  auditoria: AuditRepository;
  criar(nome: string): Promise<Categoria>;
  listar(busca: BuscaCategorias): Promise<PaginaCategorias>;
  consultar(id: string, bloquear?: boolean): Promise<Categoria>;
  editar(id: string, nome: string): Promise<Categoria>;
};
export abstract class CategoriasRepository {
  abstract transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: CategoriasTransaction) => Promise<T>,
  ): Promise<T>;
}
