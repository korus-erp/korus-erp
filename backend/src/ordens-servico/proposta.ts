import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';

export type PropostaTipo = 'ORCAMENTO' | 'PRECO_ACORDADO';

export type ItemProposta = {
  descricao: string;
  quantidade: number;
  valorUnitario: string;
};

export type TaxaDiagnostico = {
  valor: string;
  autorizadaPreviamente: boolean;
};

export type TerceirizacaoProposta = {
  id: string;
  escopo: string;
  prestadorAcordado: string | null;
};

export type ComandoProposta = {
  terceirizacoes: TerceirizacaoProposta[];
  chaveIdempotencia: string;
  tipo: PropostaTipo;
  diagnostico: string;
  taxaDiagnostico: TaxaDiagnostico | null;
  incluirTaxaDiagnostico?: true;
  itens: ItemProposta[];
  valorTotal: string;
  condicoes: string | null;
  condicoesGarantia: string | null;
};

const CAMPOS_COMANDO = [
  'chaveIdempotencia',
  'tipo',
  'diagnostico',
  'taxaDiagnostico',
  'incluirTaxaDiagnostico',
  'itens',
  'valorTotal',
  'condicoes',
  'condicoesGarantia',
  'terceirizacoes',
];
const CAMPOS_ITEM = ['descricao', 'quantidade', 'valorUnitario'];
const MAX_ITENS = 100;
/** NUMERIC(11,2): valor máximo em centavos, sem ponto flutuante binário. */
const MAX_VALOR_CENTAVOS = 99_999_999_999n;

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

/** Valor monetário decimal exato: string com até 2 casas, centavos como BigInt. */
function valorMonetario(
  value: unknown,
  campo: string,
): {
  valor: string;
  centavos: bigint;
} {
  if (typeof value !== 'string')
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  const normalizado = value.trim();
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(normalizado))
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  const [inteiro, decimal = ''] = normalizado.split('.');
  const centavos =
    BigInt(inteiro) * 100n + BigInt((decimal + '00').slice(0, 2));
  if (centavos > MAX_VALOR_CENTAVOS)
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return {
    valor: `${inteiro}.${(decimal + '00').slice(0, 2)}`,
    centavos,
  };
}

function quantidade(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > 2_147_483_647
  )
    throw new ApplicationError('VALIDATION', 'Quantidade inválida.');
  return value;
}

function tipoValido(value: unknown): PropostaTipo {
  if (value !== 'ORCAMENTO' && value !== 'PRECO_ACORDADO')
    throw new ApplicationError('VALIDATION', 'Tipo de proposta inválido.');
  return value;
}

function itens(value: unknown): ItemProposta[] {
  if (value === undefined) return [];
  if (!Array.isArray(value))
    throw new ApplicationError('VALIDATION', 'Itens inválidos.');
  if (value.length === 0 || value.length > MAX_ITENS)
    throw new ApplicationError('VALIDATION', 'Itens inválidos.');
  return value.map((item) => {
    const campos = objeto(item, CAMPOS_ITEM);
    return {
      descricao: textoObrigatorio(campos.descricao, 'Descrição do item', 500),
      quantidade: quantidade(campos.quantidade),
      valorUnitario: valorMonetario(campos.valorUnitario, 'Valor unitário')
        .valor,
    };
  });
}

/**
 * Total do orçamento discriminado: soma exata em centavos (BigInt), sem
 * ponto flutuante binário, respeitando o limite NUMERIC(11,2) (DC-03).
 */
function calcularTotal(comandoItens: ItemProposta[]): string {
  let total = 0n;
  for (const item of comandoItens) {
    const { centavos } = valorMonetario(item.valorUnitario, 'Valor unitário');
    total += BigInt(item.quantidade) * centavos;
    if (total > MAX_VALOR_CENTAVOS)
      throw new ApplicationError('VALIDATION', 'Valor total inválido.');
  }
  const inteiro = total / 100n;
  const decimal = String(total % 100n).padStart(2, '0');
  return `${inteiro}.${decimal}`;
}

export function normalizarPrestador(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

function terceirizacoes(value: unknown): TerceirizacaoProposta[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_ITENS)
    throw new ApplicationError('VALIDATION', 'Terceirizações inválidas.');
  const resultado = value.map((item) => {
    const campos = objeto(item, ['id', 'escopo', 'prestadorAcordado']);
    return {
      id: uuid(campos.id, 'Terceirização'),
      escopo: textoObrigatorio(campos.escopo, 'Escopo da terceirização', 2000),
      prestadorAcordado: textoOpcional(campos.prestadorAcordado, 'Prestador acordado', 500),
    };
  });
  if (new Set(resultado.map((item) => item.id)).size !== resultado.length)
    throw new ApplicationError('VALIDATION', 'Terceirizações duplicadas.');
  return resultado;
}

export function normalizarProposta(input: unknown): ComandoProposta {
  const body = objeto(input, CAMPOS_COMANDO);
  if (body.taxaDiagnostico !== undefined && body.taxaDiagnostico !== null)
    throw new ApplicationError(
      'CONFLICT',
      'Taxa de diagnóstico exige autorização prévia registrada antes da avaliação.',
    );
  if (body.incluirTaxaDiagnostico !== undefined && body.incluirTaxaDiagnostico !== true)
    throw new ApplicationError('VALIDATION', 'Indicação de taxa de diagnóstico inválida.');
  const chaveIdempotencia = uuid(
    body.chaveIdempotencia,
    'Chave de idempotência',
  );
  const tipo = tipoValido(body.tipo);
  const comandoItens = itens(body.itens);
  let valorTotal: string;
  if (tipo === 'ORCAMENTO') {
    if (comandoItens.length === 0)
      throw new ApplicationError(
        'VALIDATION',
        'Orçamento discriminado exige itens.',
      );
    if (body.valorTotal !== undefined)
      throw new ApplicationError(
        'VALIDATION',
        'Valor total não se aplica ao orçamento discriminado.',
      );
    valorTotal = calcularTotal(comandoItens);
  } else {
    if (body.itens !== undefined)
      throw new ApplicationError(
        'VALIDATION',
        'Itens não se aplicam ao preço acordado.',
      );
    valorTotal = valorMonetario(body.valorTotal, 'Valor total').valor;
  }
  return {
    chaveIdempotencia,
    terceirizacoes: terceirizacoes(body.terceirizacoes),
    tipo,
    diagnostico: textoObrigatorio(body.diagnostico, 'Diagnóstico', 2000),
    taxaDiagnostico: null,
    ...(body.incluirTaxaDiagnostico === true ? { incluirTaxaDiagnostico: true as const } : {}),
    itens: comandoItens,
    valorTotal,
    condicoes: textoOpcional(body.condicoes, 'Condições', 2000),
    condicoesGarantia: textoOpcional(
      body.condicoesGarantia,
      'Condições de garantia',
      1000,
    ),
  };
}

/**
 * Hash de idempotência do comando de proposta. A proposta não contém dados
 * pessoais estruturados do cliente; textos livres (diagnóstico, condições)
 * seguem o mesmo tratamento do padrão de idempotência do estoque.
 */
export function hashDoComando(
  filialId: string,
  comando: ComandoProposta,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        filialId: uuid(filialId, 'Filial'),
        chaveIdempotencia: comando.chaveIdempotencia,
        tipo: comando.tipo,
        diagnostico: comando.diagnostico,
        taxaDiagnostico: comando.taxaDiagnostico,
        ...(comando.incluirTaxaDiagnostico ? { incluirTaxaDiagnostico: true } : {}),
        itens: comando.itens,
        // Preserva o hash de comandos históricos sem terceirização.
        ...(comando.terceirizacoes.length ? { terceirizacoes: comando.terceirizacoes } : {}),
        valorTotal: comando.valorTotal,
        condicoes: comando.condicoes,
        condicoesGarantia: comando.condicoesGarantia,
      }),
    )
    .digest('hex');
}
