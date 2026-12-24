import type { VendaProposta } from '../vendas/vendas.repository.js';
import type { FiltrosOrcamento } from './filtros.js';
import type {
  Emissao,
  Emissor,
  Documento,
  ProdutoComercial,
} from './emissao.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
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
  historico?: { nome: string | null; documento: string } | null;
};
export type Detalhe = Resumo & Proposta & { podeCancelar: boolean };
export type LocalConferencia = {
  produtoId: string;
  localId: string;
  descricao: string;
  disponivel: number;
  unidades: string[];
};
export interface OrcamentosTransaction {
  vendas(): Promise<VendaProposta>;
  reciboConversao(
    chave: string,
  ): Promise<{ vendaId: string; hash: string } | null>;
  conversaoExistente(orcamentoId: string): Promise<boolean>;
  vincularConversao(
    orcamentoId: string,
    comercial: number,
    chave: string,
    hash: string,
    abertura: Awaited<ReturnType<VendaProposta['abrirProposta']>>,
  ): Promise<void>;
  autorizarConferencia(): Promise<{ clientes: boolean }>;
  opcoesConferencia(ids: string[]): Promise<{
    caixas: { id: string; abertaEm: Date }[];
    locais: LocalConferencia[];
    catalogo: { id: string; controle: string; preco: string }[];
  }>;
  propostaEmitida(
    id: string,
    comercial: number,
  ): Promise<Proposta & { clienteId: string | null }>;
  emissor(): Promise<Emissor>;
  documento(id: string, comercial?: number): Promise<Documento | null>;
  reciboEmissao(
    chave: string,
  ): Promise<{ orcamentoId: string; comercial: number; hash: string } | null>;
  emitir(
    id: string,
    versao: number,
    comercial: number,
    chave: string,
    hash: string,
    emissao: Emissao,
  ): Promise<void>;
  validarCliente(id: string): Promise<void>;
  clientes(
    ids: string[],
  ): Promise<
    Map<string, { id: string; nome: string | null; documento: string }>
  >;
  readonly auditoria: AuditRepository;
  listar(
    p: FiltrosOrcamento,
  ): Promise<Pagina & { itens: Resumo[]; total: number }>;
  produtos(p: ReturnType<typeof pesquisa>): Promise<
    Pagina & {
      itens: Array<Omit<Captura, 'capturadoEm'> & { referencia: string }>;
      total: number;
    }
  >;
  catalogo(ids: string[], bloquear?: boolean): Promise<ProdutoComercial[]>;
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
    proposta: Proposta & {
      clienteId: string | null;
      justificativaDescarte?: string;
      justificativaCancelamento?: string;
    },
  ): Promise<string>;
}
export abstract class OrcamentosRepository {
  abstract transaction<T>(
    ctx: TenantAuthorizationContext,
    fn: (tx: OrcamentosTransaction) => Promise<T>,
    escrita?: boolean,
  ): Promise<T>;
}
