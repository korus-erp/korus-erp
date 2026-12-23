import type { AuditRepository } from '../audit/audit.repository.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import type {
  DadosCliente,
  DocumentoCliente,
  FiltrosClientes,
} from './cliente-dados.js';

export type Cliente = DadosCliente & {
  id: string;
  cpf: string | null;
  cnpj: string | null;
  versao: number;
};

export type ClienteResumo = Pick<Cliente, 'id' | 'cpf' | 'cnpj' | 'nome'> & {
  bairro: string | null;
};

export interface ClientesTransaction {
  readonly auditoria: AuditRepository;
  criar(
    dados: DadosCliente & { documento: DocumentoCliente },
  ): Promise<Cliente>;
  buscar(documento: DocumentoCliente): Promise<Cliente | null>;
  listar(
    filtros: FiltrosClientes,
  ): Promise<{
    itens: ClienteResumo[];
    total: number;
    pagina: number;
    limite: number;
  }>;
  consultar(id: string): Promise<Cliente>;
  editar(id: string, versao: number, dados: DadosCliente): Promise<Cliente>;
}

export abstract class ClientesRepository {
  abstract transaction<T>(
    contexto: TenantAuthorizationContext,
    operacao: (tx: ClientesTransaction) => Promise<T>,
    escrita?: boolean,
  ): Promise<T>;
}
