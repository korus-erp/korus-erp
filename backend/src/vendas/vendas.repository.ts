import type { Conclusao } from './conclusao.js';
import type { calcular, Politica } from './calculo-comercial.js';
import type {
  ComandoComercial,
  filtroFila,
  configurarPolitica,
} from './venda.js';
import type { AuditRepository, AuditValue } from '../audit/audit.repository.js';
import type { FilialAuthorizationContext } from '../authorization/authorization-context.js';
import type { CaixaTransaction } from '../caixa/caixa.repository.js';
import type { VendaEstado } from '../generated/prisma/enums.js';
import type {
  Comando,
  ComandoItem,
  PosVenda,
  filtroVendas,
  paginaHistorico,
  vincularCliente,
} from './venda.js';

export type IdentificacaoCliente = NonNullable<ReturnType<typeof vincularCliente>['cliente']>;
export type Cliente = {
  id: string;
  cpf: string | null;
  cnpj: string | null;
  nome: string | null;
  telefone: string | null;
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
  resultado?: unknown;
};
export type Pagina = ReturnType<typeof paginaHistorico>;
export type Filtro = ReturnType<typeof filtroVendas>;
export type Item = {
  origem?: 'ORCAMENTO' | 'ADICIONAL';
  id: string;
  produtoId: string;
  localId: string;
  localDescricao?: string;
  nomeProduto: string;
  controleEstoque: string;
  quantidade: number;
  precoUnitario: string;
  unidadesIds: string[];
  reservas: {
    id: string;
    unidadeId: string | null;
    estado: string;
    quantidade: number;
    criadaEm: Date;
    expiraEm: Date;
    resolvidaEm: Date | null;
    origemId: string | null;
  }[];
  precoCusto?: string | null;
};
export type Evento = Pick<Registro, 'acao' | 'versao'> & {
  atorUsuarioId: string | null;
  ocorridoEm: Date;
};

export type Comercial = ReturnType<typeof calcular> & {
  politica: Politica;
  versaoComercial: number;
  aprovacaoId: string | null;
  estadoAprovacao: string | null;
  elegivelComercialmente: boolean;
  ajusteRejeitado: boolean;
};

export interface VendasTransaction {
  readonly clientesHabilitados: boolean;
  exigirClientes(): Promise<void>;
  nomesResponsaveis(): Promise<Map<string, string>>;
  posVenda: {
    executar(
      venda: Venda,
      comando: PosVenda,
      hash: string,
    ): Promise<{
      venda: Venda;
      inspecoesAuditadas: AuditValue[];
      resultado: {
        operacaoId: string;
        total: string;
        caixaId: string | null;
        origemId: string | null;
        itens: AuditValue[];
      };
    }>;
    detalhe(id: string): Promise<object>;
    operacoes(
      id: string,
      pagina: Pagina,
    ): Promise<{ itens: unknown[]; total: number }>;
  };
  concluir(
    venda: Venda,
    comando: Conclusao,
    hashConteudo: string,
  ): Promise<{
    venda: Venda;
    resultado: unknown;
    efeitos: {
      totalLiquido: string;
      dinheiroRecebido: string;
      troco: string;
      aprovacaoId: string | null;
      movimentosEstoque: string[];
      pagamentos: string[];
    };
  }>;
  prepararEdicao(venda: Venda, comando: Comando): Promise<Venda>;
  validarElegibilidadeComercial(vendaId: string): Promise<Comercial>;
  detalheComercial(venda: Venda, itens: Item[]): Promise<Comercial>;
  fila(
    filtro: ReturnType<typeof filtroFila>,
  ): Promise<{ itens: unknown[]; total: number }>;
  executarComercial(
    venda: Venda,
    comando: ComandoComercial,
  ): Promise<{ venda: Venda; resultado: Comercial; autoaprovacao: boolean }>;
  auditoria: AuditRepository;
  politica(): Promise<{
    empresa: { versao: number; minutos: number };
    filial: { versao: number; minutos: number } | null;
    prazoReservaMinutos: number;
    comercial: {
      empresa: Politica;
      filial: Politica | null;
      efetiva: Politica;
    };
  }>;
  configurar(
    comando: ReturnType<typeof configurarPolitica>,
    hash: string,
  ): Promise<
    ({ versao: number; minutos: number } | Politica) & { repetida: boolean }
  >;
  alterarItem(
    venda: Venda,
    comando: ComandoItem,
  ): Promise<{
    venda: Venda;
    resultado: unknown;
    itemId: string;
    anterior: number;
    posterior: number;
  }>;
  cancelar(venda: Venda): Promise<{ venda: Venda; liberadas: number }>;
  validarVigencia(venda: Venda): Promise<void>;
  prepararConsumo(
    vendaId: string,
    versao: number,
  ): Promise<{ id: string; quantidade: number; unidadeId: string | null }[]>;
  caixa: Pick<CaixaTransaction, 'bloquearCaixaAberto'>;
  buscarChave(chave: string): Promise<Registro | null>;
  registrar(
    comando: Pick<Comando, 'chaveIdempotencia'>,
    registro: Registro,
  ): Promise<void>;
  criar(caixaId: string): Promise<Venda>;
  consultar(id: string, bloquear?: boolean): Promise<Venda>;
  vincular(
    venda: Venda,
    cliente: IdentificacaoCliente | null,
  ): Promise<{ venda: Venda; alteracao: AlteracaoCliente | null }>;
  identificacaoNaConclusao(id: string): Promise<{ nome: string | null; documento: string } | null>;
  buscarCliente(
    filtro: { cpf: string } | { cnpj: string } | { id: string },
  ): Promise<Cliente | null>;
  listar(filtro: Filtro): Promise<{ itens: Venda[]; total: number; resumo?: { concluidas: number; comDevolucao: number; canceladas: number }; vendedores?: { id: string; nome: string }[] }>;
  carrinho(id: string): Promise<{ itens: Item[]; subtotal: string }>;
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

export type LinhaProposta = {
  produtoId: string;
  localId: string;
  quantidade: number;
  unidades: string[];
  precoUnitario: string;
  precoCatalogo: string;
  nome: string;
  controle: string;
};

export interface VendaProposta {
  bloquearConversao(
    caixaId: string,
    linhas: Pick<LinhaProposta, 'produtoId' | 'localId' | 'unidades'>[],
  ): Promise<void>;
  abrirProposta(
    caixaId: string,
    clienteId: string | null,
    validade: Date,
    linhas: LinhaProposta[],
  ): Promise<{
    vendaId: string;
    origens: { itemId: string; produtoId: string; precoCatalogo: string }[];
  }>;
}
