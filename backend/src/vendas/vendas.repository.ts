import type { AuditRepository } from '../audit/audit.repository.js';
import type { FilialAuthorizationContext } from '../authorization/authorization-context.js';
import type { CaixaTransaction } from '../caixa/caixa.repository.js';
import type { VendaEstado } from '../generated/prisma/enums.js';
import type {
  Comando,
  filtroVendas,
  paginaHistorico,
  vincularCliente,
} from './venda.js';

export type Cliente = ReturnType<typeof vincularCliente>['cliente'] & {
  id: string;
};
export type AlteracaoCliente = {
  clienteCriado: boolean;
  nomeAlterado: boolean;
  telefoneAlterado: boolean;
};
export type Venda = {
  id: string;
  caixaId: string;
  vendedorId: string;
  clienteId: string | null;
  estado: VendaEstado;
  versao: number;
  criadaEm: Date;
  expiraEm: Date | null;
  concluidaEm: Date | null;
};
export type Registro = {
  vendaId: string;
  estado: VendaEstado;
  versao: number;
  clienteId: string | null;
  expiraEm: Date | null;
  acao: string;
  atorUsuarioId: string;
  hashConteudo: string;
};
export type Pagina = ReturnType<typeof paginaHistorico>;
export type Filtro = ReturnType<typeof filtroVendas>;
export type Item = {
  id: string;
  produtoId: string;
  localId: string;
  nomeProduto: string;
  controleEstoque: string;
  quantidade: number;
  precoUnitario: string;
  unidadesIds: string[];
  precoCusto?: string | null;
};
export type Evento = Pick<Registro, 'acao' | 'versao' | 'atorUsuarioId'> & {
  ocorridoEm: Date;
};

export interface VendasTransaction {
  auditoria: AuditRepository;
  caixa: Pick<CaixaTransaction, 'bloquearCaixaAberto'>;
  buscarChave(chave: string): Promise<Registro | null>;
  registrar(comando: Comando, registro: Registro): Promise<void>;
  criar(caixaId: string): Promise<Venda>;
  consultar(id: string, bloquear?: boolean): Promise<Venda>;
  vincular(
    venda: Venda,
    cliente: Omit<Cliente, 'id'>,
  ): Promise<{ venda: Venda; alteracao: AlteracaoCliente }>;
  buscarCliente(
    filtro: { cpf: string } | { id: string },
  ): Promise<Cliente | null>;
  listar(filtro: Filtro): Promise<{ itens: Venda[]; total: number }>;
  itens(id: string): Promise<Item[]>;
  historico(
    id: string,
    pagina: Pagina,
  ): Promise<{ itens: Evento[]; total: number }>;
}

export abstract class VendasRepository {
  abstract transaction<T>(
    context: FilialAuthorizationContext,
    modo: 'leitura' | 'escrita',
    fn: (tx: VendasTransaction) => Promise<T>,
  ): Promise<T>;
}
