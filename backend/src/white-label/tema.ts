import { PublicValidationError } from '../common/errors/application-error.js';

export class TemaInvalidoError extends PublicValidationError {}

export interface TemaVisual {
  nome: string;
  primaria: string;
  secundaria: string;
  cabecalho: 'PADRAO' | 'SECUNDARIA';
  cantos: 'PADRAO' | 'RETOS';
}

export const temaPadrao: TemaVisual = {
  nome: 'Korus',
  primaria: '#42D674',
  secundaria: '#0F172A',
  cabecalho: 'PADRAO',
  cantos: 'PADRAO',
};

const branco = '#FFFFFF';
const preto = '#000000';
const cor = /^#[A-Fa-f0-9]{6}$/;

export function validarRascunho(
  input: unknown,
  atual: TemaVisual = temaPadrao,
): TemaVisual {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TemaInvalidoError('Informe os campos de identidade visual.');
  }
  const campos = input as Record<string, unknown>;
  if (Object.keys(campos).some((campo) => !Object.hasOwn(temaPadrao, campo))) {
    throw new TemaInvalidoError('A identidade visual contém um campo desconhecido.');
  }
  const novo = { ...atual, ...campos };
  if (
    typeof novo.nome !== 'string' ||
    !novo.nome.trim() ||
    novo.nome.trim().length > 80 ||
    /[\p{Cc}]/u.test(novo.nome)
  ) {
    throw new TemaInvalidoError('Informe um nome de exibição de 1 a 80 caracteres.');
  }
  if (
    typeof novo.primaria !== 'string' || !cor.test(novo.primaria) ||
    typeof novo.secundaria !== 'string' || !cor.test(novo.secundaria)
  ) {
    throw new TemaInvalidoError('Informe as cores no formato hexadecimal #RRGGBB.');
  }
  if (!['PADRAO', 'SECUNDARIA'].includes(novo.cabecalho) ||
      !['PADRAO', 'RETOS'].includes(novo.cantos)) {
    throw new TemaInvalidoError('Selecione um estilo de cabeçalho e cantos válido.');
  }
  return {
    nome: novo.nome.trim(),
    primaria: novo.primaria.toUpperCase(),
    secundaria: novo.secundaria.toUpperCase(),
    cabecalho: novo.cabecalho,
    cantos: novo.cantos,
  };
}

function rgb(hex: string) {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
}

function luminancia(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a: string, b: string) {
  const x = luminancia(a);
  const y = luminancia(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function tokensDoTema(tema: TemaVisual) {
  const tinta = rgb('#0F172A');
  const primariaForte = `#${rgb(tema.primaria)
    .map((canal, i) => Math.round(0.7 * canal + 0.3 * tinta[i]).toString(16).padStart(2, '0'))
    .join('')}`;
  const textoPrimario = [preto, branco].find(
    (texto) => contraste(texto, tema.primaria) >= 4.5 && contraste(texto, primariaForte) >= 4.5,
  );
  const fundoCabecalho = tema.cabecalho === 'SECUNDARIA' ? tema.secundaria : branco;
  const textoCabecalho = contraste(preto, fundoCabecalho) >= 4.5 ? preto : branco;
  return { primariaForte, textoPrimario: textoPrimario ?? preto, fundoCabecalho, textoCabecalho };
}

export function validarPublicacao(tema: TemaVisual) {
  const tokens = tokensDoTema(tema);
  if (
    contraste(tokens.textoPrimario, tema.primaria) < 4.5 ||
    contraste(tokens.textoPrimario, tokens.primariaForte) < 4.5 ||
    contraste(tokens.primariaForte, branco) < 3 ||
    contraste(tokens.primariaForte, tokens.fundoCabecalho) < 3 ||
    contraste(tokens.textoCabecalho, tokens.fundoCabecalho) < 4.5
  ) {
    throw new TemaInvalidoError('A paleta não oferece contraste suficiente para texto, controles e foco.');
  }
  return tokens;
}
