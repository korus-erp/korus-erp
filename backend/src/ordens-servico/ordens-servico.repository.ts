import type { CaixaPagamentoOsParticipant, CaixaMovimentoPersistido } from '../caixa/caixa.repository.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import type { EstoqueTransaction } from '../estoque/estoque.repository.js';
import type {
  OrdemServicoSituacao,
  OsCustodiaEventoTipo,
  PropostaSituacao,
} from './estados.js';
import type { ComandoUsoPeca } from './peca.js';
import type { ComandoProposta, PropostaTipo } from './proposta.js';
import type { ComandoRecepcao, OsIdentificadorTipo } from './recepcao.js';

export type IdentificadorPublico = {
  tipo: OsIdentificadorTipo;
  valor: string;
};

export type ChecklistItemPublico = {
  item: string;
  condicao: string;
  observacao: string | null;
};

export type OrdemServicoPublica = {
  id: string;
  empresaId: string;
  filialId: string;
  situacao: OrdemServicoSituacao;
  motivoEncerramento: string | null;
  cliente: {
    cpf: string;
    nome: string;
    telefone: string;
  };
  aparelho: {
    marca: string | null;
    modelo: string | null;
    cor: string | null;
    identificadores: IdentificadorPublico[];
  };
  defeitoRelatado: string;
  checklistEstruturaVersao: number;
  checklist: ChecklistItemPublico[];
  custodia: {
    tipo: OsCustodiaEventoTipo;
    observacao: string | null;
    ocorridoEm: Date;
  }[];
  recibo: {
    versao: number;
    conteudo: unknown;
    geradoEm: Date;
  } | null;
  criadaEm: Date;
  atualizadaEm: Date;
};

export type ResultadoRecepcao = {
  ordemServico: OrdemServicoPublica;
  repetido: boolean;
};

export type ItemPropostaPublico = {
  descricao: string;
  quantidade: number;
  valorUnitario: string;
};

export type PropostaPublica = {
  id: string;
  osId: string;
  numeroVersao: number;
  situacao: PropostaSituacao;
  tipo: PropostaTipo;
  diagnostico: string;
  taxaDiagnostico: {
    valor: string;
    autorizadaPreviamente: boolean;
  } | null;
  itens: ItemPropostaPublico[];
  valorTotal: string;
  condicoes: string | null;
  condicoesGarantia: string | null;
  criadaEm: Date;
};

export type PropostaResumoPublica = Pick<
  PropostaPublica,
  'id' | 'numeroVersao' | 'situacao' | 'valorTotal'
>;

export type OrdemServicoResumoPublico = Pick<
  OrdemServicoPublica,
  | 'id'
  | 'empresaId'
  | 'filialId'
  | 'situacao'
  | 'motivoEncerramento'
  | 'criadaEm'
  | 'atualizadaEm'
> & {
  cliente: Pick<OrdemServicoPublica['cliente'], 'nome'>;
  aparelho: Pick<OrdemServicoPublica['aparelho'], 'marca' | 'modelo'>;
  propostaVigente: PropostaResumoPublica | null;
};

export type OrdemServicoDetalhePublico = OrdemServicoPublica & {
  propostas: PropostaPublica[];
  propostaVigente: PropostaPublica | null;
  recibos: NonNullable<OrdemServicoPublica['recibo']>[];
};

export type UsoPecaPublico = {
  id: string;
  osId: string;
  propostaId: string;
  numeroVersao: number;
  produtoId: string;
  localId: string;
  quantidade: number;
  unidadesIds: string[];
  movimentoEstoqueId: string;
  atorUsuarioId: string;
  ocorridoEm: Date;
};

export type UsoPecaPersistido = UsoPecaPublico & {
  empresaId: string;
  filialId: string;
  chaveIdempotencia: string;
  hashConteudo: string;
};

export type FiltrosOrdensServico = {
  pagina: number;
  limite: number;
  situacao?: OrdemServicoSituacao;
  cpf?: string;
  busca?: string;
  filialId?: string;
};

export type PaginaOrdensServico = {
  itens: OrdemServicoResumoPublico[];
  total: number;
  pagina: number;
  limite: number;
};

export type ResultadoPublicacaoProposta = {
  proposta: PropostaPublica;
  ordemServicoSituacao: OrdemServicoSituacao;
  repetido: boolean;
};

export type OrdemServicoPersistida = {
  id: string;
  empresaId: string;
  filialId: string;
  situacao: OrdemServicoSituacao;
  motivoEncerramento: string | null;
  cliente: {
    cpf: string;
    nome: string;
    telefone: string;
  };
  aparelho: {
    marca: string | null;
    modelo: string | null;
    cor: string | null;
    identificadores: IdentificadorPublico[];
  };
  defeitoRelatado: string;
  checklistEstruturaVersao: number;
  checklist: ChecklistItemPublico[];
  custodia: {
    tipo: OsCustodiaEventoTipo;
    observacao: string | null;
    ocorridoEm: Date;
  }[];
  recibo: {
    versao: number;
    conteudo: unknown;
    geradoEm: Date;
  } | null;
  chaveIdempotencia: string;
  hashConteudo: string;
  atorUsuarioId: string;
  criadaEm: Date;
  atualizadaEm: Date;
};

export type PropostaPersistida = PropostaPublica & {
  chaveIdempotencia: string;
  hashConteudo: string;
  publicadaPor: string;
  ordemServicoSituacao: OrdemServicoSituacao;
};

export type DadosCriacaoOrdemServico = ComandoRecepcao & {
  hashConteudo: string;
  recebidaEm: Date;
  reciboVersao: number;
  reciboConteudo: unknown;
};

export type DadosCriacaoProposta = ComandoProposta & {
  osId: string;
  numeroVersao: number;
  situacao: 'AGUARDANDO_DECISAO';
  hashConteudo: string;
};

export type DadosUsoPeca = ComandoUsoPeca & {
  osId: string;
  propostaId: string;
  movimentoEstoqueId: string;
  ocorridoEm: Date;
  hashConteudo: string;
};

/** Participante vinculado à transação autorizada; não abre conexão própria. */
export type OrdemServicoTransaction = {
  auditoria: AuditRepository;
  caixa: CaixaPagamentoOsParticipant;
  estoque: EstoqueTransaction;
  totalPago(osId: string): Promise<string>;
  listarPagamentos(osId: string): Promise<CaixaMovimentoPersistido[]>;
  bloquearChaveIdempotencia(chave: string): Promise<void>;
  buscarOrdemServicoPorChave(
    chave: string,
  ): Promise<OrdemServicoPersistida | null>;
  criarOrdemServico(
    dados: DadosCriacaoOrdemServico,
  ): Promise<OrdemServicoPersistida>;
  buscarPropostaPorChave(chave: string): Promise<PropostaPersistida | null>;
  bloquearOrdemServico(osId: string): Promise<OrdemServicoPersistida>;
  contarPropostas(osId: string): Promise<number>;
  buscarPropostaVigente(osId: string): Promise<PropostaPersistida | null>;
  substituirProposta(propostaId: string): Promise<void>;
  linksRevogadosNaPublicacao(osId: string, numeroVersao: number): Promise<string[]>;
  criarProposta(dados: DadosCriacaoProposta): Promise<PropostaPersistida>;
  atualizarSituacao(
    osId: string,
    situacaoAtual: OrdemServicoSituacao,
    situacaoNova: OrdemServicoSituacao,
  ): Promise<void>;
  consultarReciboAtual(osId: string): Promise<{ versao: number } | null>;
  registrarRecibo(
    osId: string,
    versao: number,
    conteudo: unknown,
  ): Promise<void>;
  decidirPresencial(dados: {
    osId: string;
    numeroVersao: number;
    tipo: 'AUTORIZADA' | 'RECUSADA';
    chaveIdempotencia: string;
    clienteIdentificacao: string;
    referenciaManifestacao: string;
  }): Promise<ResultadoDecisao>;
  emitirLink(dados: {
    osId: string;
    propostaId: string;
    chaveIdempotencia: string;
    tokenHash: string;
  }): Promise<ResultadoLinkEmitido>;
  revogarLink(dados: {
    osId: string;
    linkId: string;
    chaveIdempotencia: string;
  }): Promise<{ linkId: string; repetido: boolean }>;
  buscarUsoPecaPorChave(chave: string): Promise<UsoPecaPersistido | null>;
  registrarUsoPeca(dados: DadosUsoPeca): Promise<UsoPecaPersistido>;
};

export type ResultadoDecisao = {
  decisaoId: string;
  numeroVersao: number;
  situacao: OrdemServicoSituacao;
  repetido: boolean;
};

export type ResultadoLinkEmitido = {
  linkId: string;
  numeroVersao: number;
  expiraEm: string;
  repetido: boolean;
};

export type ConsultaLink = {
  propostaId: string;
  numeroVersao: number;
  tipo: PropostaTipo;
  diagnostico: string;
  itens: ItemPropostaPublico[];
  valorTotal: string;
  condicoes: string | null;
  condicoesGarantia: string | null;
  expiraEm: string;
};

export abstract class OrdensServicoRepository {
  abstract listar(
    context: TenantAuthorizationContext,
    filtros: FiltrosOrdensServico,
  ): Promise<PaginaOrdensServico>;
  abstract consultarPorId(
    context: TenantAuthorizationContext,
    osId: string,
  ): Promise<OrdemServicoDetalhePublico | null>;
  abstract transaction<T>(
    context: TenantAuthorizationContext,
    operation: (tx: OrdemServicoTransaction) => Promise<T>,
  ): Promise<T>;
  abstract consultarLink(tokenHash: string): Promise<ConsultaLink | null>;
  abstract decidirLink(dados: {
    tokenHash: string;
    numeroVersao: number;
    tipo: 'AUTORIZADA' | 'RECUSADA';
    chaveIdempotencia: string;
  }): Promise<ResultadoDecisao>;
}
