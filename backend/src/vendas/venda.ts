import { createHash } from 'node:crypto';
import { Cpf } from '../common/cpf.js';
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

export function buscaCpf(input: unknown) {
  return cpf(campos(input, ['cpf']).cpf);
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
  return {
    acao: 'VINCULAR_CLIENTE' as const,
    vendaId: uuid(id),
    chaveIdempotencia: uuid(body.chaveIdempotencia),
    versaoEsperada: versao,
    cliente: { cpf: cpf(body.cpf), nome, telefone },
  };
}

export type Comando = ReturnType<typeof iniciarVenda | typeof vincularCliente>;
export function hashComando(comando: Comando) {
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

export function filtroVendas(input: unknown) {
  const query = campos(input, [
    'pagina',
    'limite',
    'estado',
    'inicio',
    'fim',
    'vendedorId',
    'clienteId',
  ]);
  const estado = query.estado;
  if (
    estado !== undefined &&
    (typeof estado !== 'string' || !Object.hasOwn(VendaEstado, estado))
  )
    invalido();
  const inicio = periodo(query.inicio);
  const fim = periodo(query.fim);
  if (inicio && fim && fim < inicio) invalido();
  if (fim) fim.setUTCDate(fim.getUTCDate() + 1);
  return {
    ...paginar(query),
    estado: estado as VendaEstado | undefined,
    inicio,
    fim,
    vendedorId:
      query.vendedorId === undefined ? undefined : uuid(query.vendedorId),
    clienteId:
      query.clienteId === undefined ? undefined : uuid(query.clienteId),
  };
}

export function clientePublico(
  cliente: {
    id: string;
    cpf: string;
    nome: string | null;
    telefone: string | null;
  } | null,
) {
  if (!cliente) return null;
  return {
    id: cliente.id,
    nome: cliente.nome,
    cpf: '***.***.***-' + cliente.cpf.slice(-2),
    telefone: cliente.telefone ? '*******' + cliente.telefone.slice(-2) : null,
  };
}
