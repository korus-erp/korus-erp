import {
  centavos,
  decimal,
  normalizar,
  type Ajuste,
} from './calculo-comercial.js';
import { createHash } from 'node:crypto';
import { selecaoUnidades } from '../estoque/composicao-unidades.js';
import { Cpf } from '../common/cpf.js';
import { Cnpj } from '../empresas/domain/cnpj.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';
import { VendaEstado } from '../generated/prisma/enums.js';

function invalido(): never {
  throw new ApplicationError('VALIDATION', 'Dados da venda inválidos.');
}

function campos(input: unknown, permitidos: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !permitidos.includes(k))
  )
    invalido();
  return input as Record<string, unknown>;
}

export function uuid(valor: unknown) {
  if (typeof valor !== 'string' || !isValidUuid(valor)) invalido();
  return valor.toLowerCase();
}

function cpf(valor: unknown) {
  if (
    typeof valor !== 'string' ||
    !/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(valor.trim())
  )
    invalido();
  return Cpf.from(valor).value;
}

function documentoCliente(body: Record<string, unknown>) {
  if ('cpf' in body) {
    if ('documento' in body) invalido();
    return { cpf: cpf(body.cpf) };
  }
  const valor = body.documento;
  if (typeof valor !== 'string' || valor.length > 32) invalido();
  if (/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(valor.trim()))
    return { cpf: cpf(valor) };
  return { cnpj: Cnpj.from(valor).value };
}

export function buscaDocumento(input: unknown) {
  return documentoCliente(campos(input, ['cpf', 'documento']));
}

export function iniciarVenda(input: unknown) {
  const body = campos(input, ['caixaId', 'chaveIdempotencia']);
  return {
    acao: 'INICIAR_VENDA' as const,
    chaveIdempotencia: uuid(body.chaveIdempotencia),
    caixaId: uuid(body.caixaId),
  };
}

export function vincularCliente(id: string, input: unknown) {
  const body = campos(input, [
    'chaveIdempotencia',
    'versaoEsperada',
    'cpf',
    'documento',
    'nome',
    'telefone',
  ]);
  const versao = body.versaoEsperada;
  if (
    typeof versao !== 'number' ||
    !Number.isInteger(versao) ||
    versao < 1 ||
    versao >= 2147483647
  )
    invalido();
  let nome = null;
  if (body.nome != null) {
    if (
      typeof body.nome !== 'string' ||
      !body.nome.trim() ||
      body.nome.trim().length > 120 ||
      Array.from(body.nome).some((c) => c.charCodeAt(0) < 32)
    )
      invalido();
    nome = body.nome.trim();
  }
  let telefone = null;
  if (body.telefone != null) {
    if (typeof body.telefone !== 'string') invalido();
    telefone = body.telefone.replace(/[() .-]/g, '');
    if (!/^[1-9]\d{9,10}$/.test(telefone)) invalido();
  }
  if (body.documento === null && ['cpf', 'nome', 'telefone'].some((campo) => campo in body))
    invalido();
  return {
    acao: 'VINCULAR_CLIENTE' as const,
    vendaId: uuid(id),
    chaveIdempotencia: uuid(body.chaveIdempotencia),
    versaoEsperada: versao,
    cliente: body.documento === null ? null : { ...documentoCliente(body), nome, telefone },
  };
}

function controle(body: Record<string, unknown>, minimo = 1) {
  const versao = body.versaoEsperada;
  if (
    typeof versao !== 'number' ||
    !Number.isInteger(versao) ||
    versao < minimo ||
    versao >= 2147483647
  )
    invalido();
  return {
    versaoEsperada: versao,
    chaveIdempotencia: uuid(body.chaveIdempotencia),
  };
}

const comuns = ['versaoEsperada', 'chaveIdempotencia'];
export function editarItem(id: string, input: unknown, itemId?: string) {
  const body = campos(input, [
    ...comuns,
    'quantidade',
    'unidadesIds',
    ...(itemId === undefined ? ['produtoId', 'localId'] : []),
  ]);
  const quantidade = body.quantidade;
  if (
    typeof quantidade !== 'number' ||
    !Number.isInteger(quantidade) ||
    quantidade < 1 ||
    quantidade > 2147483647
  )
    invalido();
  const dados = {
    ...controle(body),
    vendaId: uuid(id),
    quantidade,
    unidadesIds: selecaoUnidades(body.unidadesIds),
  };
  return itemId === undefined
    ? {
        ...dados,
        acao: 'INCLUIR_ITEM' as const,
        produtoId: uuid(body.produtoId),
        localId: uuid(body.localId),
      }
    : { ...dados, acao: 'ALTERAR_ITEM' as const, itemId: uuid(itemId) };
}

export function removerItem(
  id: string,
  itemId: string,
  chave: unknown,
  versao: unknown,
) {
  if (typeof versao !== 'string' || !/^[1-9]\d*$/.test(versao)) invalido();
  return {
    ...controle({ versaoEsperada: Number(versao), chaveIdempotencia: chave }),
    acao: 'REMOVER_ITEM' as const,
    vendaId: uuid(id),
    itemId: uuid(itemId),
  };
}

function valorPagamento(valor: unknown) {
  const n = centavos(valor);
  if (n === 0n || n >= 10n ** 11n) invalido();
  return decimal(n);
}

function pagamento(input: unknown) {
  const p = campos(input, [
    'meio',
    'valor',
    'confirmadoManualmente',
    'parcelas',
    'valorRecebido',
  ]);
  const meio = p.meio;
  if (meio === 'DINHEIRO') {
    campos(p, ['meio', 'valorRecebido']);
    return {
      meio,
      recebido: valorPagamento(p.valorRecebido),
      confirmadoManualmente: false,
      parcelas: null,
    } as const;
  }
  if (
    (meio !== 'PIX' && meio !== 'CARTAO_DEBITO' && meio !== 'CARTAO_CREDITO') ||
    p.confirmadoManualmente !== true
  )
    invalido();
  let parcelas: number | null = null;
  if (meio === 'CARTAO_CREDITO') {
    if (
      typeof p.parcelas !== 'number' ||
      !Number.isInteger(p.parcelas) ||
      p.parcelas < 1 ||
      p.parcelas > 99
    )
      invalido();
    parcelas = p.parcelas;
  } else if ('parcelas' in p) invalido();
  if ('valorRecebido' in p) invalido();
  return {
    meio,
    recebido: valorPagamento(p.valor),
    confirmadoManualmente: true,
    parcelas,
  } as const;
}

export function concluirVenda(id: string, input: unknown) {
  const body = campos(input, [
    'versaoEsperada',
    'chaveIdempotencia',
    'pagamentos',
  ]);
  if (!Array.isArray(body.pagamentos) || body.pagamentos.length > 50)
    invalido();
  return {
    acao: 'CONCLUIR_VENDA' as const,
    vendaId: uuid(id),
    ...controle(body),
    pagamentos: body.pagamentos.map(pagamento),
  };
}

export function cancelarVenda(id: string, input: unknown) {
  const body = campos(input, [...comuns, 'justificativa']);
  if (
    body.justificativa !== undefined &&
    (typeof body.justificativa !== 'string' || !body.justificativa.trim())
  )
    invalido();
  return {
    ...controle(body),
    acao: 'CANCELAR_VENDA' as const,
    vendaId: uuid(id),
    justificativa: body.justificativa?.trim(),
  };
}

export function configurarPrazo(input: unknown) {
  const body = campos(input, [...comuns, 'escopo', 'prazoReservaMinutos']);
  const minutos = body.prazoReservaMinutos;
  if (
    typeof minutos !== 'number' ||
    !Number.isInteger(minutos) ||
    minutos < 5 ||
    minutos > 120
  )
    invalido();
  const escopo = body.escopo;
  if (escopo !== 'EMPRESA' && escopo !== 'FILIAL') invalido();
  return { ...controle(body, 0), escopo, minutos };
}

export type ComandoItem = ReturnType<typeof editarItem | typeof removerItem>;
export type Comando =
  | ComandoComercial
  | ComandoItem
  | ReturnType<typeof concluirVenda>
  | ReturnType<
      typeof iniciarVenda | typeof vincularCliente | typeof cancelarVenda
    >;
export function hashComando(
  comando:
    | Comando
    | PosVenda
    | (ReturnType<typeof configurarPolitica> & { filialId: string }),
) {
  return createHash('sha256').update(JSON.stringify(comando)).digest('hex');
}

function inteiro(valor: unknown, padrao: number, max: number) {
  if (valor === undefined) return padrao;
  if (
    typeof valor !== 'string' ||
    !/^[1-9]\d*$/.test(valor) ||
    Number(valor) > max
  )
    invalido();
  return Number(valor);
}

function periodo(valor: unknown) {
  if (valor === undefined) return undefined;
  if (typeof valor !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(valor)) invalido();
  const data = new Date(valor);
  if (
    !Number.isFinite(data.valueOf()) ||
    data.toISOString().slice(0, 10) !== valor
  )
    invalido();
  return data;
}

function paginar(query: Record<string, unknown>) {
  return {
    pagina: inteiro(query.pagina, 1, 100000),
    limite: inteiro(query.limite, 20, 100),
  };
}

export function paginaHistorico(input: unknown) {
  return paginar(campos(input, ['pagina', 'limite']));
}

function instanteDoFiltro(valor: unknown) {
  if (valor === undefined) return undefined;
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(valor)) invalido();
  const data = new Date(valor);
  if (!Number.isFinite(data.valueOf()) || data.toISOString() !== valor) invalido();
  return data;
}

export function filtroVendas(input: unknown) {
  const query = campos(input, [
    'pagina',
    'limite',
    'estado',
    'inicio',
    'fim',
    'inicioEm',
    'fimAntesDe',
    'vendedorId',
    'vendedorNome',
    'clienteId',
  ]);
  const estado = query.estado;
  if (
    estado !== undefined &&
    (typeof estado !== 'string' || !Object.hasOwn(VendaEstado, estado))
  )
    invalido();
  const porInstante = query.inicioEm !== undefined || query.fimAntesDe !== undefined;
  if (porInstante && (query.inicio !== undefined || query.fim !== undefined)) invalido();
  const inicio = porInstante ? instanteDoFiltro(query.inicioEm) : periodo(query.inicio);
  const fim = porInstante ? instanteDoFiltro(query.fimAntesDe) : periodo(query.fim);
  if (fim && !porInstante) fim.setUTCDate(fim.getUTCDate() + 1);
  if (inicio && fim && fim <= inicio) invalido();
  const vendedorNome = query.vendedorNome;
  if (vendedorNome !== undefined && (typeof vendedorNome !== 'string' || !vendedorNome.trim() || vendedorNome.length > 120 || Array.from(vendedorNome).some(c => c.charCodeAt(0) < 32))) invalido();
  return {
    ...paginar(query),
    estado: estado as VendaEstado | undefined,
    inicio,
    fim,
    vendedorId:
      query.vendedorId === undefined ? undefined : uuid(query.vendedorId),
    vendedorNome: typeof vendedorNome === 'string' ? vendedorNome.trim() : undefined,
    clienteId:
      query.clienteId === undefined ? undefined : uuid(query.clienteId),
  };
}

export function clientePublico(
  cliente: {
    id: string;
    cpf?: string | null;
    cnpj?: string | null;
    nome: string | null;
    telefone: string | null;
  } | null,
) {
  if (!cliente) return null;
  return {
    id: cliente.id,
    nome: cliente.nome,
    ...(cliente.cpf
      ? { cpf: cliente.cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') }
      : { cnpj: cliente.cnpj?.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5') }),
    telefone: cliente.telefone ? '*******' + cliente.telefone.slice(-2) : null,
  };
}

export function configurarPolitica(input: unknown) {
  if (input && typeof input === 'object' && 'prazoReservaMinutos' in input)
    return configurarPrazo(input);
  const body = campos(input, [
    ...comuns,
    'escopo',
    'limiteDescontoPercentual',
    'limiteAcrescimoPercentual',
  ]);
  const escopo = body.escopo;
  if (escopo !== 'EMPRESA' && escopo !== 'FILIAL') invalido();
  return {
    ...controle(body, 0),
    escopo,
    limiteDescontoPercentual: normalizar(body.limiteDescontoPercentual, true),
    limiteAcrescimoPercentual: normalizar(body.limiteAcrescimoPercentual, true),
  };
}

export function ajustar(id: string, input: unknown) {
  const body = campos(input, [...comuns, 'tipo', 'modalidade', 'valor']);
  const { tipo, modalidade } = body;
  let ajuste: Ajuste | null = null;
  if (tipo === 'SEM_AJUSTE') {
    if ('modalidade' in body || 'valor' in body) invalido();
  } else {
    if (
      (tipo !== 'DESCONTO' && tipo !== 'ACRESCIMO') ||
      (modalidade !== 'FIXO' && modalidade !== 'PERCENTUAL')
    )
      invalido();
    ajuste = {
      tipo,
      modalidade,
      valor: normalizar(body.valor, modalidade === 'PERCENTUAL'),
    };
  }
  return {
    ...controle(body),
    vendaId: uuid(id),
    acao: 'AJUSTAR_VENDA' as const,
    ajuste,
  };
}

function motivo(valor: unknown) {
  if (
    typeof valor !== 'string' ||
    !valor.trim() ||
    valor.trim().length > 500 ||
    /[\p{Cc}\p{Cs}]/u.test(valor)
  )
    invalido();
  return valor.trim();
}

export function solicitar(id: string, input: unknown) {
  const body = campos(input, [...comuns, 'justificativa']);
  return {
    ...controle(body),
    vendaId: uuid(id),
    acao: 'SOLICITAR_APROVACAO' as const,
    justificativa: motivo(body.justificativa),
  };
}

export function decidir(id: string, aprovacaoId: string, input: unknown) {
  const body = campos(input, [...comuns, 'decisao', 'justificativa']);
  if (body.decisao !== 'APROVAR' && body.decisao !== 'REJEITAR') invalido();
  const aprovar = body.decisao === 'APROVAR';
  return {
    ...controle(body),
    vendaId: uuid(id),
    aprovacaoId: uuid(aprovacaoId),
    acao: aprovar ? ('APROVAR_AJUSTE' as const) : ('REJEITAR_AJUSTE' as const),
    justificativa:
      aprovar && body.justificativa === undefined
        ? null
        : motivo(body.justificativa),
  };
}

export type ComandoComercial = ReturnType<
  typeof ajustar | typeof solicitar | typeof decidir
>;

export function filtroFila(input: unknown) {
  const query = campos(input, ['estado', 'pagina', 'limite']);
  const estado = query.estado === undefined ? 'PENDENTE' : query.estado;
  if (
    typeof estado !== 'string' ||
    !['PENDENTE', 'APROVADA', 'REJEITADA', 'INVALIDADA'].includes(estado)
  )
    invalido();
  return { ...paginar(query), estado };
}

function destino(input: unknown, posterior: boolean) {
  const d = campos(input, [
    'itemVendaId',
    'quantidade',
    'unidadesIds',
    'resultado',
    'condicao',
    'destinacao',
    'localId',
  ]);
  const { quantidade, resultado } = d;
  if (
    typeof quantidade !== 'number' ||
    !Number.isInteger(quantidade) ||
    quantidade < 1 ||
    quantidade > 2147483647
  )
    invalido();
  const unidadesIds = selecaoUnidades(d.unidadesIds);
  if (unidadesIds && unidadesIds.length !== quantidade) invalido();
  const base = { itemVendaId: uuid(d.itemVendaId), quantidade, unidadesIds };
  if (resultado !== 'APTO_REVENDA' && d.localId !== undefined) invalido();
  if (resultado === 'PENDENTE_INSPECAO') {
    if (posterior || d.condicao !== undefined || d.destinacao !== undefined)
      invalido();
    return { ...base, resultado: 'PENDENTE_INSPECAO' as const };
  }
  if (resultado !== 'APTO_REVENDA' && resultado !== 'NAO_APTO_REVENDA')
    invalido();
  return {
    ...base,
    resultado: resultado as 'APTO_REVENDA' | 'NAO_APTO_REVENDA',
    condicao: motivo(d.condicao),
    destinacao: motivo(d.destinacao),
    localId: resultado === 'APTO_REVENDA' ? uuid(d.localId) : null,
  };
}

function estorno(input: unknown) {
  const e = campos(input, [
    'pagamentoOriginalId',
    'valor',
    'confirmadoManualmente',
  ]);
  if (e.confirmadoManualmente !== undefined && e.confirmadoManualmente !== true)
    invalido();
  return {
    pagamentoOriginalId: uuid(e.pagamentoOriginalId),
    valor: valorPagamento(e.valor),
    confirmadoManualmente: e.confirmadoManualmente === true,
  };
}

export function posVenda(
  id: string,
  input: unknown,
  acao: 'DEVOLVER_VENDA' | 'CANCELAR_CONCLUIDA' | 'INSPECIONAR_VENDA',
  origemId?: string,
) {
  const posterior = acao === 'INSPECIONAR_VENDA';
  const campo = acao === 'CANCELAR_CONCLUIDA' ? 'destinacoes' : 'itens';
  const body = campos(input, [
    ...comuns,
    campo,
    ...(posterior ? [] : ['caixaId', 'justificativa', 'estornos']),
  ]);
  const itens = body[campo];
  if (!Array.isArray(itens) || !itens.length) invalido();
  const base = {
    ...controle(body),
    vendaId: uuid(id),
    itens: itens.map((i: unknown) => destino(i, posterior)),
  };
  if (acao === 'INSPECIONAR_VENDA')
    return {
      ...base,
      acao,
      origemId: origemId === undefined ? null : uuid(origemId),
    };
  if (!Array.isArray(body.estornos) || body.estornos.length > 50) invalido();
  const estornos = body.estornos
    .map(estorno)
    .sort((a, b) => a.pagamentoOriginalId.localeCompare(b.pagamentoOriginalId));
  if (
    new Set(estornos.map((e) => e.pagamentoOriginalId)).size !== estornos.length
  )
    invalido();
  return {
    ...base,
    acao,
    caixaId: uuid(body.caixaId),
    justificativa: motivo(body.justificativa),
    estornos,
  };
}
export type PosVenda = ReturnType<typeof posVenda>;
