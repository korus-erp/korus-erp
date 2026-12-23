import type { CaixaPagamentoOsParticipant, CaixaMovimentoPersistido } from '../caixa/caixa.repository.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import type { EstoqueTransaction } from '../estoque/estoque.repository.js';
import type { RegistroPublicacao } from '../white-label/white-label.repository.js';
import type {
  OrdemServicoSituacao,
  OsCustodiaEventoTipo,
  PropostaSituacao,
} from './estados.js';
import type { ComandoUsoPeca } from './peca.js';
import type { ComandoConferenciaPeca, ComandoEstornoPeca } from './peca-correcao.js';
import type { ComandoProposta, PropostaTipo, TerceirizacaoProposta } from './proposta.js';
import type { ComandoRecepcao, OsIdentificadorTipo } from './recepcao.js';

import type { DecisaoGarantia, RetornoGarantia } from './garantia.js';
import type { EstadoFinanceiro, EventoFinanceiro } from './financeiro.js';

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
  conclusao: {
    numeroVersao: number;
    resultadoTecnico: string;
    condicaoFinal: string;
    concluidaEm: Date;
    concluidaPor: string;
  } | null;
  garantia: {
    propostaId: string;
    termos: string | null;
    inicioEm: Date | null;
    prazoDias?: number;
    vigencia?: RetornoGarantia['vigencia'];
  } | null;
  retornoGarantia?: RetornoGarantia;
  retirada: {
    recebedorIdentificacao: string;
    entregueEm: Date;
    entreguePor: string;
  } | null;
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
    responsavelUsuarioId: string;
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
  retornosGarantia?: { id: string; criadaEm: Date }[];
  eventosFinanceiros?: Omit<EventoFinanceiro, 'chaveIdempotencia'>[];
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

export type EstornoPecaPersistido = {
  id: string;
  osId: string;
  usoId: string;
  movimentoSaidaId: string;
  quantidade: number;
  unidadesIds: string[];
  motivo: string;
  chaveIdempotencia: string;
  hashConteudo: string;
  atorUsuarioId: string;
  ocorridoEm: Date;
};

export type ConferenciaPecaPersistida = {
  id: string;
  osId: string;
  usoId: string;
  estornoId: string;
  condicao: 'APTA' | 'INAPTA';
  quantidade: number;
  unidadesIds: string[];
  localId: string | null;
  movimentoEntradaId: string | null;
  observacao: string | null;
  chaveIdempotencia: string;
  hashConteudo: string;
  atorUsuarioId: string;
  ocorridoEm: Date;
};

export type PaginaPecas = {
  itens: Array<{
    uso: UsoPecaPublico;
    produto: { id: string; nome: string };
    local: { id: string; codigo: string; descricao: string };
    quantidadeEstornada: number;
    quantidadeAplicada: number;
    quantidadeDevolvida: number;
    quantidadeInapta: number;
    quantidadePendente: number;
    totalEstornos: number;
    estornos: Array<
      Omit<EstornoPecaPersistido, 'chaveIdempotencia' | 'hashConteudo'> & {
        quantidadeDevolvida: number;
        quantidadeInapta: number;
        quantidadePendente: number;
        totalConferencias: number;
        conferencias: Array<
          Omit<ConferenciaPecaPersistida, 'chaveIdempotencia' | 'hashConteudo'>
        >;
      }
    >;
  }>;
  resumo: {
    quantidadeUtilizada: number;
    quantidadeEstornada: number;
    quantidadeAplicada: number;
    quantidadeDevolvida: number;
    quantidadeInapta: number;
    quantidadePendente: number;
  };
  total: number;
  pagina: number;
  limite: number;
  limiteHistorico: number;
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
  conclusao: OrdemServicoPublica['conclusao'];
  conclusaoChave: string | null;
  garantia: OrdemServicoPublica['garantia'];
  retornoGarantia?: RetornoGarantia;
  decisaoGarantia?: DecisaoGarantia;
  retirada: OrdemServicoPublica['retirada'];
  retiradaChave: string | null;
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
    responsavelUsuarioId: string;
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
  retornoGarantia?: RetornoGarantia;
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

export type DadosEstornoPeca = ComandoEstornoPeca & {
  osId: string;
  usoId: string;
  movimentoSaidaId: string;
  hashConteudo: string;
};

export type DadosConferenciaPeca = ComandoConferenciaPeca & {
  osId: string;
  usoId: string;
  estornoId: string;
  movimentoEntradaId: string | null;
  ocorridoEm?: Date;
  hashConteudo: string;
};

/** Participante vinculado à transação autorizada; não abre conexão própria. */
export type OrdemServicoTransaction = {
  auditoria: AuditRepository;
  caixa: CaixaPagamentoOsParticipant;
  estoque: EstoqueTransaction;
  estadoFinanceiro(osId: string): Promise<EstadoFinanceiro>;
  taxaDiagnosticoAtiva(osId: string): Promise<string | null>;
  eventoFinanceiroPorChave(chave: string): Promise<EventoFinanceiro | null>;
  registrarEventoFinanceiro(evento: Omit<EventoFinanceiro, 'ocorridoEm' | 'atorUsuarioId'>): Promise<EventoFinanceiro>;
  compensadoPorPagamento(pagamentoId: string): Promise<string>;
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
  decidirGarantia(osId: string, decisao: DecisaoGarantia): Promise<void>;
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
  concluir(dados: {
    osId: string;
    chaveIdempotencia: string;
    numeroVersao: number;
    resultadoTecnico: string;
    condicaoFinal: string;
    propostaId: string;
    termosGarantia: string | null;
    garantiaPrazoDias: number | null;
    concluidaEm: Date;
  }): Promise<void>;
  listarPecasAplicadas(osId: string): Promise<Array<{
    usoId: string;
    produtoId: string;
    numeroVersao: number;
    quantidadeAplicada: number;
  }>>;
  retirar(dados: {
    osId: string;
    situacaoAtual: 'PRONTA_PARA_RETIRADA' | 'RECUSADA_AGUARDANDO_RETIRADA';
    chaveIdempotencia: string;
    recebedorIdentificacao: string;
    motivo: 'REPARO_REALIZADO' | 'ORCAMENTO_RECUSADO';
    entregueEm: Date;
  }): Promise<{ id: string }>;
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
  buscarUsoPecaPorId(id: string): Promise<UsoPecaPersistido | null>;
  buscarEstornoPorChave(chave: string): Promise<EstornoPecaPersistido | null>;
  buscarConferenciaPorChave(chave: string): Promise<ConferenciaPecaPersistida | null>;
  buscarEstornoPorId(id: string): Promise<EstornoPecaPersistido | null>;
  bloquearCorrecao(tipo: 'uso' | 'estorno', id: string): Promise<void>;
  listarEstornosDoUso(usoId: string): Promise<EstornoPecaPersistido[]>;
  listarConferenciasDoEstorno(estornoId: string): Promise<ConferenciaPecaPersistida[]>;
  registrarEstornoPeca(dados: DadosEstornoPeca): Promise<EstornoPecaPersistido>;
  registrarConferenciaPeca(dados: DadosConferenciaPeca): Promise<ConferenciaPecaPersistida>;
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
  taxaDiagnostico?: string;
  condicoes: string | null;
  condicoesGarantia: string | null;
  terceirizacoes: TerceirizacaoProposta[];
  expiraEm: string;
  temaPublicado: RegistroPublicacao | null;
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
  abstract listarPecas(
    context: TenantAuthorizationContext,
    osId: string,
    pagina: number,
    limite: number,
    limiteHistorico?: number,
  ): Promise<PaginaPecas>;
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
