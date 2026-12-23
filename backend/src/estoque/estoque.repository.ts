import type { AuditRepository } from '../audit/audit.repository.js';
import type { ComposicaoUnidadesTransaction } from './composicao-unidades.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import type {
  ComandoMovimento,
  EstoqueClassificacao,
  MovimentoEstoqueSentido,
  MovimentoEstoqueTipo,
} from './movimento.js';

export type ProdutoResumo = {
  id: string;
  nome: string;
  codigoBarras: string | null;
};

export type SaldoEstoque = {
  produtoId: string;
  classificacao: EstoqueClassificacao;
  disponivel: number;
  reservado: number;
  emTransito: number;
  atualizadoEm: Date | null;
};

export type SaldoComProduto = SaldoEstoque & {
  fisico?: number;
  produto: ProdutoResumo;
  localId?: string;
  local?: string;
};

export type MovimentoEstoque = {
  reservadoPosterior?: number | null;
  transitoPosterior?: number | null;
  local?: string | null;
  unidadesIds?: string[];
  localId?: string | null;
  id: string;
  empresaId: string;
  filialId: string;
  produtoId: string;
  classificacao: EstoqueClassificacao;
  tipo: MovimentoEstoqueTipo;
  sentido: MovimentoEstoqueSentido;
  quantidade: number;
  custoUnitario: string | null;
  origem: string | null;
  destino: string | null;
  justificativa: string | null;
  observacao: string | null;
  vendaId?: string;
  itemVendaId?: string;
  operacaoVinculadaId: string | null;
  chaveIdempotencia: string;
  hashConteudo: string;
  disponivelAnterior: number;
  disponivelPosterior: number;
  atorUsuarioId: string;
  ocorridoEm: Date;
  produto?: ProdutoResumo;
};

export type MovimentoEstoquePublico = Omit<
  MovimentoEstoque,
  'chaveIdempotencia' | 'hashConteudo'
>;

export type ResultadoMovimento = {
  movimento: MovimentoEstoquePublico;
  saldo: Omit<SaldoEstoque, 'reservado' | 'emTransito'> & {
    reservado: number | null;
    emTransito: number | null;
  };
  repetido: boolean;
};

export type BuscaSaldos = {
  paraVenda?: boolean;
  localId?: string;
  produtoId?: string;
  classificacao?: EstoqueClassificacao;
  pagina: number;
  limite: number;
};

export type PaginaSaldos = {
  itens: SaldoComProduto[];
  total: number;
  pagina: number;
  limite: number;
};

export type BuscaMovimentos = {
  localId?: string;
  produtoId?: string;
  tipo?: MovimentoEstoqueTipo;
  classificacao?: EstoqueClassificacao;
  pagina: number;
  limite: number;
};

export type PaginaMovimentos = {
  itens: (MovimentoEstoquePublico & { responsavel: string })[];
  total: number;
  pagina: number;
  limite: number;
};

export type DadosMovimento = ComandoMovimento & {
  inspecaoVendaId?: string;
  baixaVenda?: { vendaId: string; itemVendaId: string; ocorridoEm: Date };
  disponivelAnterior: number;
  disponivelPosterior: number;
  hashConteudo: string;
};

/** Participante vinculado à transação autorizada; não abre conexão própria. */
export type EstoqueTransaction = {
  unidades: ComposicaoUnidadesTransaction;
  auditoria: AuditRepository;
  bloquearChaveIdempotencia(chave: string): Promise<void>;
  buscarMovimentoPorChave(chave: string): Promise<MovimentoEstoque | null>;
  validarProduto(produtoId: string): Promise<void>;
  referenciaDeVenda(id: string): Promise<boolean>;
  referenciaDeOs(id: string): Promise<boolean>;
  atualizarLocal(comando: ComandoMovimento): Promise<void>;
  garantirSaldoParaAtualizacao(
    produtoId: string,
    classificacao: EstoqueClassificacao,
  ): Promise<SaldoEstoque>;
  atualizarSaldo(
    produtoId: string,
    classificacao: EstoqueClassificacao,
    disponivel: number,
  ): Promise<SaldoEstoque>;
  registrarMovimento(dados: DadosMovimento): Promise<MovimentoEstoque>;
  consultarSaldo(produtoId: string): Promise<SaldoEstoque[]>;
  listarSaldos(busca: BuscaSaldos): Promise<PaginaSaldos>;
  listarMovimentos(busca: BuscaMovimentos): Promise<PaginaMovimentos>;
};

export abstract class EstoqueRepository {
  abstract transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: EstoqueTransaction) => Promise<T>,
    paraVenda?: boolean,
  ): Promise<T>;
}
