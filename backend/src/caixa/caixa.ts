import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';

export const MEIOS_PAGAMENTO = [
  'DINHEIRO',
  'PIX',
  'CARTAO_DEBITO',
  'CARTAO_CREDITO',
] as const;

export type MeioPagamento = (typeof MEIOS_PAGAMENTO)[number];
export type TipoMovimentoCaixa = 'FUNDO' | 'SANGRIA' | 'PAGAMENTO_OS' | 'PAGAMENTO_VENDA' | 'ESTORNO_VENDA';
export type TipoComandoCaixa = 'ABRIR' | 'FUNDO' | 'SANGRIA' | 'FECHAR' | 'PAGAMENTO_OS' | 'PAGAMENTO_VENDA' | 'ESTORNO_VENDA';

export type ValorMonetario = {
  valor: string;
  centavos: bigint;
};

export type ComandoAbrirCaixa = {
  chaveIdempotencia: string;
  fundoInicial: string;
  motivoFundoInicial: string | null;
};

export type ComandoMovimentoCaixa = {
  chaveIdempotencia: string;
  valor: string;
  motivo: string;
};

export type ComandoFecharCaixa = {
  chaveIdempotencia: string;
  contagens: Record<MeioPagamento, string>;
};

export type ContagemCaixa = Record<
  MeioPagamento,
  { esperado: string; contado: string; diferenca: string }
>;

const CAMPOS_ABERTURA = [
  'chaveIdempotencia',
  'fundoInicial',
  'motivoFundoInicial',
];
const CAMPOS_MOVIMENTO = ['chaveIdempotencia', 'valor', 'motivo'];
const CAMPOS_FECHAMENTO = ['chaveIdempotencia', 'contagens'];
const CAMPOS_CONTAGEM = [...MEIOS_PAGAMENTO];

function objeto(value: unknown, campos: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((campo) => !campos.includes(campo))
  )
    throw new ApplicationError('VALIDATION', 'Parâmetros inválidos.');
  return value as Record<string, unknown>;
}

function uuid(value: unknown, campo: string): string {
  if (typeof value !== 'string' || !isValidUuid(value))
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return value.toLowerCase();
}

export function valorMonetario(
  value: unknown,
  campo: string,
  permitirZero: boolean,
): ValorMonetario {
  if (typeof value !== 'string')
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  const normalizado = value.trim();
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(normalizado))
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  const [inteiro, decimal = ''] = normalizado.split('.');
  const centavos =
    BigInt(inteiro) * 100n + BigInt((decimal + '00').slice(0, 2));
  if (!permitirZero && centavos === 0n)
    throw new ApplicationError('VALIDATION', `${campo} deve ser positivo.`);
  return {
    valor: `${inteiro}.${(decimal + '00').slice(0, 2)}`,
    centavos,
  };
}

export function formatarCentavos(centavos: bigint): string {
  const sinal = centavos < 0n ? '-' : '';
  const absoluto = centavos < 0n ? -centavos : centavos;
  return `${sinal}${absoluto / 100n}.${String(absoluto % 100n).padStart(2, '0')}`;
}

function textoObrigatorio(value: unknown, campo: string): string {
  if (typeof value !== 'string')
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  const normalizado = value.trim();
  if (!normalizado || normalizado.length > 500)
    throw new ApplicationError('VALIDATION', `${campo} inválido.`);
  return normalizado;
}

export function normalizarAbertura(input: unknown): ComandoAbrirCaixa {
  const body = objeto(input, CAMPOS_ABERTURA);
  const fundoInicial = valorMonetario(
    body.fundoInicial ?? '0',
    'Fundo inicial',
    true,
  ).valor;
  let motivoFundoInicial: string | null = null;
  if (body.motivoFundoInicial !== undefined) {
    if (fundoInicial === '0.00')
      throw new ApplicationError(
        'VALIDATION',
        'Motivo do fundo inicial não se aplica a valor zero.',
      );
    motivoFundoInicial = textoObrigatorio(
      body.motivoFundoInicial,
      'Motivo do fundo inicial',
    );
  }
  if (fundoInicial !== '0.00' && motivoFundoInicial === null)
    throw new ApplicationError(
      'VALIDATION',
      'Fundo inicial positivo exige motivo.',
    );
  return {
    chaveIdempotencia: uuid(body.chaveIdempotencia, 'Chave de idempotência'),
    fundoInicial,
    motivoFundoInicial,
  };
}

export function normalizarMovimento(input: unknown): ComandoMovimentoCaixa {
  const body = objeto(input, CAMPOS_MOVIMENTO);
  return {
    chaveIdempotencia: uuid(body.chaveIdempotencia, 'Chave de idempotência'),
    valor: valorMonetario(body.valor, 'Valor', false).valor,
    motivo: textoObrigatorio(body.motivo, 'Motivo'),
  };
}

export function normalizarFechamento(input: unknown): ComandoFecharCaixa {
  const body = objeto(input, CAMPOS_FECHAMENTO);
  const rawCounts = objeto(body.contagens, CAMPOS_CONTAGEM);
  if (
    Object.keys(rawCounts).length !== MEIOS_PAGAMENTO.length ||
    MEIOS_PAGAMENTO.some((meio) => rawCounts[meio] === undefined)
  )
    throw new ApplicationError(
      'VALIDATION',
      'Informe a contagem de cada meio de pagamento.',
    );
  const contagens = Object.fromEntries(
    MEIOS_PAGAMENTO.map((meio) => [
      meio,
      valorMonetario(rawCounts[meio], `Contagem ${meio}`, true).valor,
    ]),
  ) as Record<MeioPagamento, string>;
  return {
    chaveIdempotencia: uuid(body.chaveIdempotencia, 'Chave de idempotência'),
    contagens,
  };
}

export function hashComando(
  filialId: string,
  tipo: TipoComandoCaixa,
  comando: (ComandoAbrirCaixa | ComandoMovimentoCaixa | ComandoFecharCaixa) & {
    caixaId?: string;
  },
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        filialId,
        tipo,
        ...comando,
        chaveIdempotencia: undefined,
      }),
    )
    .digest('hex');
}
