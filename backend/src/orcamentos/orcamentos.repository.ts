import type { AuditRepository } from '../audit/audit.repository.js';
import type { FilialAuthorizationContext } from '../authorization/authorization-context.js';
import type { calcular, paginacao, pesquisa } from './rascunho.js';
import type { Captura } from './precos.js';
type Pagina = ReturnType<typeof paginacao>;
export type Proposta = Omit<ReturnType<typeof calcular>, 'excecoes'>;
export type Resumo = {
  clienteId: string | null;
  id: string;
  numero: string;
  vendedor: string | null;
  versao: number;
  total: string;
  criadoEm: Date;
  estado: string;
};
export type Detalhe = Resumo & Proposta;
export interface OrcamentosTransaction {
  validarCliente(id: string): Promise<void>;
  clientes(
    ids: string[],
  ): Promise<
    Map<string, { id: string; nome: string | null; documento: string }>
  >;
  readonly auditoria: AuditRepository;
  listar(p: Pagina): Promise<Pagina & { itens: Resumo[]; total: number }>;
  produtos(p: ReturnType<typeof pesquisa>): Promise<
    Pagina & {
      itens: Array<Omit<Captura, 'capturadoEm'> & { referencia: string }>;
      total: number;
    }
  >;
  catalogo(ids: string[], bloquear?: boolean): Promise<Captura[]>;
  saldosLivres(ids: string[]): Promise<Map<string, number | null>>;
  consultar(id: string, versao?: number): Promise<Detalhe>;
  bloquear(escopo: string): Promise<void>;
  recibo(
    chave: string,
  ): Promise<{ orcamentoId: string; versao: number; hash: string } | null>;
  salvar(
    id: string | undefined,
    versao: number,
    chave: string,
    hash: string,
    proposta: Proposta & { clienteId: string | null },
  ): Promise<string>;
}
export abstract class OrcamentosRepository {
  abstract transaction<T>(
    ctx: FilialAuthorizationContext,
    fn: (tx: OrcamentosTransaction) => Promise<T>,
    escrita?: boolean,
  ): Promise<T>;
}
