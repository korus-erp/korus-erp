import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';
import { Imei } from '../unidades-fisicas/imei.js';
import { Cpf } from '../common/cpf.js';

export type OsIdentificadorTipo = 'IMEI' | 'SERIAL';

export type IdentificadorAparelho = {
  tipo: OsIdentificadorTipo;
  valor: string;
};

export type ChecklistItem = {
  item: string;
  condicao: string;
  observacao: string | null;
};

export type ComandoRecepcao = {
  chaveIdempotencia: string;
  cliente: {
    cpf: string;
    nome: string;
    telefone: string;
  };
  aparelho: {
    marca: string | null;
    modelo: string | null;
    cor: string | null;
    identificadores: IdentificadorAparelho[];
  };
  defeitoRelatado: string;
  checklist: ChecklistItem[];
  osOrigemGarantiaId?: string;
  entreganteIdentificacao?: string;
  titularidadeDivergente?: boolean;
};

const CAMPOS_COMANDO = [
  'chaveIdempotencia',
  'cliente',
  'aparelho',
  'defeitoRelatado',
  'checklist',
  'osOrigemGarantiaId',
  'entreganteIdentificacao',
  'aparelhoConferido',
  'titularidadeDivergente',
];
const CAMPOS_CLIENTE = ['cpf', 'nome', 'telefone'];
const CAMPOS_APARELHO = ['marca', 'modelo', 'cor', 'identificadores'];
const CAMPOS_IDENTIFICADOR = ['tipo', 'valor'];
const CAMPOS_CHECKLIST_ITEM = ['item', 'condicao', 'observacao'];
const MAX_IDENTIFICADORES = 5;
const MAX_CHECKLIST_ITENS = 50;

function objeto(value: unknown, campos: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((campo) => !campos.includes(campo))
  )
    throw new ApplicationError('VALIDATION', 'Campos inválidos.');
  return value as Record<string, unknown>;
}

function lista(value: unknown, campo: string): unknown[] {
  if (!Array.isArray(value))
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return value;
}

function uuid(value: unknown, campo: string): string {
  if (typeof value !== 'string' || !isValidUuid(value))
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return value.toLowerCase();
}

function textoObrigatorio(
  value: unknown,
  campo: string,
  maximo: number,
): string {
  if (typeof value !== 'string')
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  const normalizado = value.trim();
  if (!normalizado || normalizado.length > maximo)
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return normalizado;
}

function textoOpcional(
  value: unknown,
  campo: string,
  maximo: number,
): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string')
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  const normalizado = value.trim();
  if (!normalizado || normalizado.length > maximo)
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return normalizado;
}

/** Telefone normalizado para dígitos (DDD + número, 10 ou 11 dígitos). */
function telefone(value: unknown): string {
  if (typeof value !== 'string')
    throw new ApplicationError('VALIDATION', 'Telefone inválido.');
  const digitos = value.replace(/\D/g, '');
  if (!/^[1-9]\d{9,10}$/.test(digitos))
    throw new ApplicationError('VALIDATION', 'Telefone inválido.');
  return digitos;
}

function cpf(value: unknown): string {
  if (typeof value !== 'string')
    throw new ApplicationError('VALIDATION', 'CPF inválido.');
  return Cpf.from(value).value;
}

function identificadores(value: unknown): IdentificadorAparelho[] {
  if (value === undefined) return [];
  const itens = lista(value, 'Identificadores');
  if (itens.length > MAX_IDENTIFICADORES)
    throw new ApplicationError('VALIDATION', 'Identificadores inválidos.');
  return itens.map((item) => {
    const campos = objeto(item, CAMPOS_IDENTIFICADOR);
    const tipo = campos.tipo;
    if (tipo === 'IMEI') {
      return {
        tipo: 'IMEI' as const,
        valor: Imei.criar(campos.valor).valor,
      };
    }
    if (tipo === 'SERIAL') {
      return {
        tipo: 'SERIAL' as const,
        valor: textoObrigatorio(campos.valor, 'Número de série', 100),
      };
    }
    throw new ApplicationError('VALIDATION', 'Identificador inválido.');
  });
}

function checklist(value: unknown): ChecklistItem[] {
  const itens = lista(value, 'Checklist');
  if (itens.length === 0 || itens.length > MAX_CHECKLIST_ITENS)
    throw new ApplicationError('VALIDATION', 'Checklist inválido.');
  return itens.map((item) => {
    const campos = objeto(item, CAMPOS_CHECKLIST_ITEM);
    return {
      item: textoObrigatorio(campos.item, 'Item do checklist', 100),
      condicao: textoObrigatorio(campos.condicao, 'Condição do item', 100),
      observacao: textoOpcional(campos.observacao, 'Observação', 500),
    };
  });
}

export function normalizarRecepcao(input: unknown): ComandoRecepcao {
  const body = objeto(input, CAMPOS_COMANDO);
  const chaveIdempotencia = uuid(
    body.chaveIdempotencia,
    'Chave de idempotência',
  );
  const cliente = objeto(body.cliente, CAMPOS_CLIENTE);
  const aparelho = objeto(body.aparelho, CAMPOS_APARELHO);
  const aparelhoIdentificadores = identificadores(aparelho.identificadores);
  const marca = textoOpcional(aparelho.marca, 'Marca', 60);
  const modelo = textoOpcional(aparelho.modelo, 'Modelo', 60);
  const retorno = body.osOrigemGarantiaId !== undefined;
  if (retorno ? (body.aparelhoConferido !== true ||
      (body.titularidadeDivergente !== undefined && typeof body.titularidadeDivergente !== 'boolean'))
      : ['entreganteIdentificacao', 'aparelhoConferido', 'titularidadeDivergente'].some(campo => campo in body))
    throw new ApplicationError('VALIDATION', 'Confirme a conferência do aparelho na OS de retorno.');
  if (!marca && !modelo && aparelhoIdentificadores.length === 0)
    throw new ApplicationError(
      'VALIDATION',
      'Aparelho exige marca, modelo ou identificador.',
    );
  return {
    chaveIdempotencia,
    cliente: {
      cpf: cpf(cliente.cpf),
      nome: textoObrigatorio(cliente.nome, 'Nome', 120),
      telefone: telefone(cliente.telefone),
    },
    aparelho: {
      marca,
      modelo,
      cor: textoOpcional(aparelho.cor, 'Cor', 40),
      identificadores: aparelhoIdentificadores,
    },
    defeitoRelatado: textoObrigatorio(
      body.defeitoRelatado,
      'Defeito relatado',
      1000,
    ),
    checklist: checklist(body.checklist),
    ...(retorno ? {
      osOrigemGarantiaId: uuid(body.osOrigemGarantiaId, 'OS de origem'),
      entreganteIdentificacao: textoObrigatorio(body.entreganteIdentificacao, 'Entregante', 200),
      titularidadeDivergente: body.titularidadeDivergente === true,
    } : {}),
  };
}

/**
 * Hash de idempotência do comando de recepção. Não inclui dados pessoais
 * (CPF, nome, telefone), identificadores do aparelho nem observações do
 * checklist: esses campos são comparados campo a campo contra a linha
 * persistida no replay, evitando reversão do hash por força bruta.
 */
export function hashDoComando(
  filialId: string,
  comando: ComandoRecepcao,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        filialId: uuid(filialId, 'Filial'),
        chaveIdempotencia: comando.chaveIdempotencia,
        aparelho: {
          marca: comando.aparelho.marca,
          modelo: comando.aparelho.modelo,
          cor: comando.aparelho.cor,
        },
        defeitoRelatado: comando.defeitoRelatado,
        checklist: comando.checklist.map((item) => ({
          item: item.item,
          condicao: item.condicao,
        })),
        ...(comando.osOrigemGarantiaId ? {
          osOrigemGarantiaId: comando.osOrigemGarantiaId,
          titularidadeDivergente: comando.titularidadeDivergente,
        } : {}),
      }),
    )
    .digest('hex');
}

function identificadoresIguais(
  a: IdentificadorAparelho[],
  b: IdentificadorAparelho[],
): boolean {
  if (a.length !== b.length) return false;
  const chave = (item: IdentificadorAparelho) => `${item.tipo}:${item.valor}`;
  return (
    [...a].map(chave).sort().join('|') === [...b].map(chave).sort().join('|')
  );
}

/**
 * Compara somente os campos que ficam fora do hash de idempotência:
 * CPF, nome, telefone, identificadores do aparelho e observações do
 * checklist. Usado no replay para decidir entre repetição e conflito.
 */
export function foraDoHashIgual(
  a: ComandoRecepcao,
  b: ComandoRecepcao,
): boolean {
  if (
    a.cliente.cpf !== b.cliente.cpf ||
    a.cliente.nome !== b.cliente.nome ||
    a.cliente.telefone !== b.cliente.telefone ||
    a.entreganteIdentificacao !== b.entreganteIdentificacao
  )
    return false;
  if (
    !identificadoresIguais(
      a.aparelho.identificadores,
      b.aparelho.identificadores,
    )
  )
    return false;
  if (a.checklist.length !== b.checklist.length) return false;
  const chave = (item: ChecklistItem) =>
    `${item.item}|${item.condicao}|${item.observacao ?? ''}`;
  return (
    [...a.checklist].map(chave).sort().join('#') ===
    [...b.checklist].map(chave).sort().join('#')
  );
}
