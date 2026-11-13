import type { CaixaPagamentoOsParticipant, CaixaMovimentoPersistido } from '../caixa/caixa.repository.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import type {
  OrdemServicoSituacao,
  OsCustodiaEventoTipo,
  PropostaSituacao,
} from './estados.js';
import type { ComandoProposta, PropostaTipo, TerceirizacaoProposta } from './proposta.js';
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
  tecnicoUsuarioId: string | null;
  tecnicoAtribuidoPor: string | null;
  tecnicoAtribuidoEm: Date | null;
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
  terceirizacoes: TerceirizacaoProposta[];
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
  tecnicoUsuarioId: string | null;
  tecnicoAtribuidoPor: string | null;
  tecnicoAtribuidoEm: Date | null;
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

/** Participante vinculado à transação autorizada; não abre conexão própria. */
export type OrdemServicoTransaction = {
  auditoria: AuditRepository;
  caixa: CaixaPagamentoOsParticipant;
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
  tecnicoEstaAtribuido(osId: string, usuarioId: string): Promise<boolean>;
  bloquearOrdemServico(osId: string): Promise<OrdemServicoPersistida>;
  consultarUsuarioParaTecnico(input: {
    usuarioId: string;
    empresaId: string;
    filialId: string;
  }): Promise<{
    id: string;
    perfil: 'ADMINISTRADOR' | 'OPERACIONAL';
    empresaId: string | null;
    filialId: string | null;
    estado: 'ATIVA' | 'BLOQUEADA' | 'DESATIVADA' | 'PENDENTE_ATIVACAO';
  } | null>;
  atribuirTecnico(dados: {
    osId: string;
    tecnicoUsuarioId: string;
    atribuidoPor: string;
    atribuidoEm: Date;
  }): Promise<OrdemServicoPersistida>;
  registrarCustodiaEvento(dados: {
    numeroVersao: number | null;
    terceirizacaoId: string | null;
    osId: string;
    tipo: OsCustodiaEventoTipo;
    responsavelUsuarioId: string;
    observacao: string | null;
    ocorridoEm: Date;
  }): Promise<{ id: string; tipo: OsCustodiaEventoTipo; observacao: string | null; ocorridoEm: Date }>;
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
  terceirizacoes: TerceirizacaoProposta[];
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
