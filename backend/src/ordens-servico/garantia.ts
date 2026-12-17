import { ApplicationError } from '../common/errors/application-error.js';
import { uuid } from './decisao.js';
import type { ComandoRecepcao } from './recepcao.js';

export type VigenciaGarantia = 'VIGENTE' | 'VENCIDA' | 'INDETERMINAVEL';

export type DecisaoGarantia = {
  resultado: 'COBERTA' | 'NEGADA';
  diagnostico: string;
  justificativa: string;
  servicosCobertos: string | null;
  decididaPor: string;
  decididaEm: string;
  chaveIdempotencia: string;
};

export type RetornoGarantia = {
  origemId: string;
  raizId: string;
  entregante: string;
  titularidadeDivergente: boolean;
  vigencia: VigenciaGarantia;
  decisao: Omit<DecisaoGarantia, 'chaveIdempotencia'> | null;
};

const dataLocal = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
});

function diaCivil(data: Date): number {
  const partes = dataLocal.formatToParts(data);
  const parte = (tipo: 'year' | 'month' | 'day') => Number(partes.find(({ type }) => type === tipo)?.value);
  return Date.UTC(parte('year'), parte('month') - 1, parte('day')) / 86_400_000;
}

export function vigenciaDaGarantia(inicio: Date | null, prazoDias: number | null, consulta: Date): VigenciaGarantia {
  if (inicio === null || prazoDias === null) return 'INDETERMINAVEL';
  return diaCivil(consulta) <= diaCivil(inicio) + prazoDias ? 'VIGENTE' : 'VENCIDA';
}

export function conferirAparelho(origem: ComandoRecepcao['aparelho'], apresentado: ComandoRecepcao['aparelho']) {
  const iguais = (a: string, b: string) => a.localeCompare(b, 'pt-BR', { sensitivity: 'accent' }) === 0;
  if (origem.identificadores.length > 0) {
    const conhecidos = apresentado.identificadores.filter(atual => origem.identificadores.some(original => original.tipo === atual.tipo));
    return conhecidos.length > 0 && conhecidos.every(atual => origem.identificadores.some(
      original => original.tipo === atual.tipo && iguais(atual.valor, original.valor),
    ));
  }
  return (['marca', 'modelo'] as const).every((campo) => {
    const original = origem[campo];
    const atual = apresentado[campo];
    return original === null || (atual !== null && iguais(original, atual));
  });
}

export function normalizarDecisaoGarantia(input: unknown): Omit<DecisaoGarantia, 'decididaEm' | 'decididaPor'> {
  const campos = ['chaveIdempotencia', 'resultado', 'diagnostico', 'justificativa', 'servicosCobertos'];
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((campo) => !campos.includes(campo)))
    throw new ApplicationError('VALIDATION', 'Dados da análise de garantia inválidos.');
  const dados = input as Record<string, unknown>;
  if (dados.resultado !== 'COBERTA' && dados.resultado !== 'NEGADA')
    throw new ApplicationError('VALIDATION', 'Resultado da análise de garantia inválido.');
  const texto = (campo: string, rotulo: string) => {
    const valor = dados[campo];
    if (typeof valor !== 'string' || !valor.trim() || valor.trim().length > 2000)
      throw new ApplicationError('VALIDATION', `${rotulo} inválido.`);
    return valor.trim();
  };
  return {
    chaveIdempotencia: uuid(dados.chaveIdempotencia, 'Chave de idempotência'),
    resultado: dados.resultado,
    diagnostico: texto('diagnostico', 'Diagnóstico técnico'),
    justificativa: texto('justificativa', 'Justificativa da análise'),
    servicosCobertos: dados.resultado === 'COBERTA' ? texto('servicosCobertos', 'Escopo coberto') : null,
  };
}
