import { isValidUuid } from '../database/transaction-executors.js';
import {
  ApplicationError,
  PublicValidationError,
} from '../common/errors/application-error.js';
import { Cpf } from '../common/cpf.js';
import { Cnpj } from '../empresas/domain/cnpj.js';

export type DocumentoCliente =
  { cpf: string; cnpj?: never } | { cpf?: never; cnpj: string };

export interface EnderecoCliente {
  cep: string;
  logradouro: string;
  numero: string | null;
  complemento: string | null;
  bairro: string;
  cidade: string;
  uf: string;
}

export interface DadosCliente {
  nome: string | null;
  telefone: string | null;
  endereco: EnderecoCliente | null;
}

const unidadesFederativas = new Set([
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
]);

function invalido(campo: string): never {
  throw new PublicValidationError(`Campo inválido: ${campo}.`);
}

export function camposCliente(input: unknown, permitidos: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((campo) => !permitidos.includes(campo))
  ) {
    invalido('cadastro de cliente');
  }
  return input as Record<string, unknown>;
}

function texto(
  valor: unknown,
  limite: number,
  campo: string,
  rejeitar = invalido,
) {
  if (
    typeof valor !== 'string' ||
    !valor.trim() ||
    valor.trim().length > limite ||
    Array.from(valor).some((caractere) => caractere.charCodeAt(0) < 32)
  )
    return rejeitar(campo);
  return valor.trim();
}

export function normalizarDocumentoCliente(
  valor: unknown,
  rejeitar = invalido,
): DocumentoCliente {
  if (typeof valor !== 'string' || valor.length > 32)
    return rejeitar('documento');
  try {
    if (/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(valor.trim())) {
      return { cpf: Cpf.from(valor).value };
    }
    return { cnpj: Cnpj.from(valor).value };
  } catch (error) {
    if (error instanceof ApplicationError && error.category === 'VALIDATION')
      return rejeitar('documento');
    throw error;
  }
}

export function normalizarNomeCliente(valor: unknown, rejeitar = invalido) {
  return valor == null
    ? null
    : texto(valor, 120, 'nome ou razão social', rejeitar);
}

export function normalizarTelefoneCliente(valor: unknown, rejeitar = invalido) {
  if (valor == null) return null;
  if (typeof valor !== 'string') return rejeitar('telefone');
  const telefone = valor.replace(/[() .-]/g, '');
  if (!/^[1-9]\d{9,10}$/.test(telefone)) rejeitar('telefone');
  return telefone;
}

function enderecoCliente(input: unknown): EnderecoCliente | null {
  if (input == null) return null;
  const body = camposCliente(input, [
    'cep',
    'logradouro',
    'numero',
    'complemento',
    'bairro',
    'cidade',
    'uf',
  ]);
  const cep = texto(body.cep, 9, 'CEP');
  const uf = texto(body.uf, 2, 'UF').toUpperCase();
  if (!/^\d{5}-?\d{3}$/.test(cep)) invalido('CEP');
  if (!unidadesFederativas.has(uf)) invalido('UF');
  return {
    cep: cep.replace('-', ''),
    logradouro: texto(body.logradouro, 120, 'logradouro'),
    numero: body.numero === null ? null : texto(body.numero, 20, 'número'),
    complemento:
      body.complemento == null
        ? null
        : texto(body.complemento, 120, 'complemento'),
    bairro: texto(body.bairro, 80, 'bairro'),
    cidade: texto(body.cidade, 80, 'cidade'),
    uf,
  };
}

export function cadastrarCliente(
  input: unknown,
): DadosCliente & { documento: DocumentoCliente } {
  const body = camposCliente(input, [
    'documento',
    'nome',
    'telefone',
    'endereco',
  ]);
  return {
    documento: normalizarDocumentoCliente(body.documento),
    nome: normalizarNomeCliente(body.nome),
    telefone: normalizarTelefoneCliente(body.telefone),
    endereco: enderecoCliente(body.endereco),
  };
}

export function editarCliente(input: unknown) {
  const body = camposCliente(input, [
    'versaoEsperada',
    'nome',
    'telefone',
    'endereco',
  ]);
  const versaoEsperada = body.versaoEsperada;
  if (
    typeof versaoEsperada !== 'number' ||
    !Number.isInteger(versaoEsperada) ||
    versaoEsperada < 1 ||
    versaoEsperada >= 2147483647
  )
    invalido('versão');
  const alteracoes: Partial<DadosCliente> = {};
  if ('nome' in body) alteracoes.nome = normalizarNomeCliente(body.nome);
  if ('telefone' in body)
    alteracoes.telefone = normalizarTelefoneCliente(body.telefone);
  if ('endereco' in body) alteracoes.endereco = enderecoCliente(body.endereco);
  return { versaoEsperada, alteracoes };
}

export interface FiltrosClientes {
  busca?: string;
  pagina: number;
  limite: number;
}

function inteiro(valor: unknown, padrao: number, maximo: number) {
  if (valor === undefined) return padrao;
  if (
    typeof valor !== 'string' ||
    !/^[1-9]\d*$/.test(valor) ||
    Number(valor) > maximo
  )
    invalido('paginação');
  return Number(valor);
}

export function listarClientes(input: unknown): FiltrosClientes {
  const query = camposCliente(input, ['busca', 'pagina', 'limite']);
  return {
    ...(query.busca === undefined
      ? {}
      : { busca: texto(query.busca, 120, 'busca') }),
    pagina: inteiro(query.pagina, 1, 100000),
    limite: inteiro(query.limite, 20, 100),
  };
}

export function validarIdCliente(id: string) {
  if (!isValidUuid(id)) invalido('identificador');
}

export function formatarDocumentoCliente(documento: string) {
  return documento.length === 11
    ? documento.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
    : documento.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
}

export function mascararDocumentoCliente(documento: string) {
  const final = documento.slice(-2);
  return documento.length === 11
    ? `***.***.***-${final}`
    : `**.***.***/****-${final}`;
}
