import { ApplicationError } from '../common/errors/application-error.js';

export const CAMPOS_CSV = [
  'id',
  'nome',
  'categoria',
  'precoVenda',
  'precoCusto',
  'controleEstoque',
  'marca',
  'modelo',
  'cor',
  'armazenamento',
  'condicao',
  'bateria',
  'garantia',
  'codigoBarras',
] as const;
export type CampoCsv = (typeof CAMPOS_CSV)[number];
export type MapaCsv = Partial<Record<CampoCsv, string>>;
export const CSV_MAX_BYTES = 1_000_000;
export const CSV_MAX_LINHAS = 500;
export type ErroImportacao = { linha: number; motivo: string };
export class CsvInvalido extends Error {
  constructor(readonly erros: ErroImportacao[]) {
    super('CSV inválido');
  }
}
function falhar(linha: number, motivo: string): never {
  throw new CsvInvalido([{ linha, motivo }]);
}

export function lerCsv(csv: string) {
  if (Buffer.byteLength(csv, 'utf8') > CSV_MAX_BYTES)
    falhar(0, 'O arquivo excede 1 MB.');
  if (!csv.trim() || csv.includes('\u0000') || csv.includes('\uFFFD'))
    falhar(0, 'Envie um arquivo CSV válido em UTF-8.');
  csv = csv.replace(/^\uFEFF/, '');
  // Choose the delimiter from the first record, ignoring quoted separators.
  let quoted = false;
  let virgulas = 0;
  let pontos = 0;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (c === '"') {
      if (quoted && csv[i + 1] === '"') i++;
      else quoted = !quoted;
    } else if (!quoted) {
      if (c === '\r' || c === '\n') break;
      if (c === ',') virgulas++;
      if (c === ';') pontos++;
    }
  }
  const separador = pontos >= virgulas ? ';' : ',';
  const registros: { linha: number; valores: string[] }[] = [];
  let valores: string[] = [];
  let valor = '';
  let aberto = false;
  let fechado = false;
  let linha = 1;
  let inicio = 1;
  function campo() {
    valores.push(valor);
    valor = '';
    fechado = false;
  }
  function registro() {
    campo();
    if (valores.some((v) => v.trim()))
      registros.push({ linha: inicio, valores });
    valores = [];
    if (registros.length > CSV_MAX_LINHAS + 1)
      falhar(inicio, 'O arquivo excede 500 linhas de dados.');
  }
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (aberto) {
      if (c === '"') {
        if (csv[i + 1] === '"') {
          valor += '"';
          i++;
        } else {
          aberto = false;
          fechado = true;
        }
      } else {
        valor += c;
        if (c === '\n' || (c === '\r' && csv[i + 1] !== '\n')) linha++;
      }
    } else if (c === separador) campo();
    else if (c === '\r' || c === '\n') {
      registro();
      if (c === '\r' && csv[i + 1] === '\n') i++;
      linha++;
      inicio = linha;
    } else if (c === '"') {
      if (valor || fechado) falhar(linha, 'Aspas em posição inválida.');
      aberto = true;
    } else {
      if (fechado) falhar(linha, 'Conteúdo após o fechamento de aspas.');
      valor += c;
    }
  }
  if (aberto) falhar(inicio, 'Campo com aspas não fechadas.');
  if (valor || valores.length || fechado) registro();
  const cabecalhos = registros.shift()?.valores.map((v) => v.trim()) ?? [];
  if (
    !cabecalhos.length ||
    cabecalhos.some((v) => !v) ||
    new Set(cabecalhos).size !== cabecalhos.length
  )
    falhar(1, 'Cabeçalhos vazios ou repetidos.');
  if (cabecalhos.length > 100) falhar(1, 'O arquivo excede 100 colunas.');
  if (!registros.length) falhar(0, 'O arquivo não contém produtos.');
  const erros = registros
    .filter((r) => r.valores.length !== cabecalhos.length)
    .map((r) => ({
      linha: r.linha,
      motivo: 'Quantidade de colunas diferente do cabeçalho.',
    }));
  if (erros.length) throw new CsvInvalido(erros);
  return { cabecalhos, registros };
}

export function comandoCsv(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new ApplicationError('VALIDATION', 'Comando inválido.');
  const body = input as Record<string, unknown>;
  if (
    Object.keys(body).some(
      (k) => !['csv', 'modo', 'mapa', 'revisao'].includes(k),
    ) ||
    typeof body.csv !== 'string' ||
    !['DEFINIDO', 'LIVRE'].includes(String(body.modo)) ||
    (body.revisao !== undefined &&
      (typeof body.revisao !== 'string' ||
        !/^[a-f0-9]{64}$/.test(body.revisao)))
  )
    throw new ApplicationError('VALIDATION', 'Comando inválido.');
  let mapa: MapaCsv | undefined;
  if (body.mapa !== undefined) {
    if (!body.mapa || typeof body.mapa !== 'object' || Array.isArray(body.mapa))
      throw new ApplicationError('VALIDATION', 'Mapeamento inválido.');
    mapa = {};
    for (const [key, value] of Object.entries(body.mapa)) {
      if (
        !CAMPOS_CSV.includes(key as CampoCsv) ||
        typeof value !== 'string' ||
        !value
      )
        throw new ApplicationError('VALIDATION', 'Mapeamento inválido.');
      mapa[key as CampoCsv] = value;
    }
  }
  return {
    csv: body.csv,
    modo: body.modo as 'DEFINIDO' | 'LIVRE',
    mapa,
    revisao: body.revisao as string | undefined,
  };
}

// Quoting alone does not prevent spreadsheet formula execution.
export function celulaCsv(value: string | null | undefined): string {
  let text = value ?? '';
  if (/^[\s]*[=+@-]/.test(text) || text.startsWith("'")) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
export function textoCsv(value: string): string {
  if (/^'(?:'|[\s]*[=+@-])/.test(value)) return value.slice(1);
  return value;
}

// Public messages are selected explicitly; ApplicationError text is never
// forwarded by default, including errors from future catalog validations.
const MOTIVOS_PUBLICOS = new Map(
  [
    'ID inválido ou repetido no arquivo.',
    'Produto não disponível nesta filial.',
    'Categoria ambígua: existem nomes repetidos.',
    'Categoria inexistente. Somente administradores podem criá-la.',
    'Categoria obrigatória para novo produto.',
    'O controle de estoque não pode ser alterado.',
    'Campos inválidos.',
    'Modo de controle imutável.',
    'Modo de controle obrigatório.',
    'Nome inválido.',
    'Nome obrigatório.',
    'Categoria inválida.',
    'Categoria obrigatória.',
    'Preço de venda inválido.',
    'Preço de venda obrigatório.',
    'Preço de custo inválido.',
    'marca inválido.',
    'modelo inválido.',
    'cor inválido.',
    'armazenamento inválido.',
    'bateria inválido.',
    'garantia inválido.',
    'codigoBarras inválido.',
    'Condição inválida.',
    'Campos obrigatórios ausentes.',
  ].map((motivo) => [motivo, motivo]),
);
export function motivoPublicoCsv(error: ApplicationError): string {
  return (
    MOTIVOS_PUBLICOS.get(error.message) ??
    'Dados da linha inválidos. Revise os campos.'
  );
}
