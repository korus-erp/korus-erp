import type { AuditRepository, AuditValue } from '../audit/audit.repository.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import type {
  ComandoAbrirCaixa,
  ComandoFecharCaixa,
  ComandoMovimentoCaixa,
  ContagemCaixa,
  MeioPagamento,
  TipoComandoCaixa,
  TipoMovimentoCaixa,
} from './caixa.js';

export type CaixaMovimentoPersistido = {
  id: string;
  empresaId: string;
  filialId: string;
  caixaId: string;
  osId: string | null;
  vendaId?: string;
  estorno?: {
    operacaoId: string;
    pagamentoId: string;
    movimentoOriginalId: string;
  };
  tipo: TipoMovimentoCaixa;
  meio: MeioPagamento;
  valor: string;
  motivo: string | null;
  atorUsuarioId: string;
  ocorridoEm: Date;
};

export type CaixaFechamentoPersistido = {
  id: string;
  empresaId: string;
  filialId: string;
  caixaId: string;
  fechadoPor: string;
  fechadoEm: Date;
  contagens: ContagemCaixa;
};

export type CaixaPersistido = {
  vendasLiquidas?: string;
  retificacoesOs?: { id: string; osId: string; pagamentoId: string; valor: string; ocorridoEm: Date }[];
  id: string;
  empresaId: string;
  filialId: string;
  abertaPor: string;
  abertaEm: Date;
  fechadoEm: Date | null;
  fundoInicial: string;
  movimentos: CaixaMovimentoPersistido[];
  fechamento: CaixaFechamentoPersistido | null;
};

export type ComandoCaixaPersistido = {
  tipo: TipoComandoCaixa;
  hashConteudo: string;
  atorUsuarioId: string;
  filialId: string;
  caixaId: string;
  resultado: { [field: string]: AuditValue };
};

export type DadosChaveCaixa = {
  chaveIdempotencia: string;
  filialId: string;
  caixaId: string;
  tipo: TipoComandoCaixa;
  hashConteudo: string;
};

export type DadosCriacaoCaixa = ComandoAbrirCaixa & {
  id: string;
};

export type DadosMovimentoCaixa = ComandoMovimentoCaixa & {
  id: string;
  caixaId: string;
  tipo: Extract<TipoMovimentoCaixa, 'FUNDO' | 'SANGRIA'>;
};

export type DadosFechamentoCaixa = ComandoFecharCaixa & {
  id: string;
  caixaId: string;
  contagensCalculadas: ContagemCaixa;
};

export type DadosPagamentoVendaCaixa = {
  chaveIdempotencia: string;
  caixaId: string;
  vendaId: string;
  pagamentoId: string;
  hashConteudo: string;
  meio: MeioPagamento;
  valor: string;
};

export type DadosPagamentoOsCaixa = {
  id: string;
  chaveIdempotencia: string;
  caixaId: string;
  osId: string;
  meio: MeioPagamento;
  valor: string;
};

export type TotaisEsperadosCaixa = Record<MeioPagamento, string>;

export type FiltroCaixas = {
  estado?: 'ABERTO' | 'FECHADO';
  pagina: number;
  limite: number;
};

/** Participant contract: it never opens or commits a database transaction. */
export type CaixaTransaction = {
  auditoria: AuditRepository;
  bloquearChaveIdempotencia(chave: string): Promise<void>;
  buscarComando(chave: string): Promise<ComandoCaixaPersistido | null>;
  criarChave(dados: DadosChaveCaixa): Promise<void>;
  gravarResultado(
    chave: string,
    resultado: ComandoCaixaPersistido['resultado'],
  ): Promise<void>;
  criarCaixa(dados: DadosCriacaoCaixa): Promise<CaixaPersistido>;
  criarMovimento(dados: DadosMovimentoCaixa): Promise<CaixaMovimentoPersistido>;
  saldoDinheiro(caixaId: string): Promise<string>;
  calcularTotaisEsperados(caixaId: string): Promise<TotaisEsperadosCaixa>;
  bloquearCaixaAberto(caixaId: string): Promise<void>;
  listarAbertos(): Promise<CaixaPersistido[]>;
  listarPagina(filtro: FiltroCaixas): Promise<{ itens: CaixaPersistido[]; total: number }>;
  consultar(caixaId: string): Promise<CaixaPersistido>;
  nomesResponsaveis(caixaId: string): Promise<ReadonlyMap<string, string>>;
  criarFechamento(
    dados: DadosFechamentoCaixa,
  ): Promise<CaixaFechamentoPersistido>;
};

/** Contract for S04-12; no payment writer is wired in S04-11. */
export type CaixaPagamentoOsParticipant = CaixaTransaction & {
  registrarPagamentoOs(
    dados: DadosPagamentoOsCaixa,
  ): Promise<CaixaMovimentoPersistido>;
  registrarCompensacaoOs(dados: DadosPagamentoOsCaixa & { tipo: 'DEVOLUCAO_OS' | 'RETIFICACAO_OS' }): Promise<CaixaMovimentoPersistido>;
};

export type CaixaPagamentoVendaParticipant = Pick<
  CaixaTransaction,
  'bloquearChaveIdempotencia' | 'bloquearCaixaAberto' | 'saldoDinheiro'
> & {
  registrarEstornoVenda(
    dados: DadosPagamentoVendaCaixa,
    operacaoId: string,
  ): Promise<string>;
  registrarPagamentoVenda(dados: DadosPagamentoVendaCaixa): Promise<string>;
};

export abstract class CaixaRepository {
  abstract transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: CaixaTransaction) => Promise<T>,
    options?: { consistentSnapshot: true },
  ): Promise<T>;
}
