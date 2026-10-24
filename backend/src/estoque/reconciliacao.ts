import { createHash } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';
import { objeto, texto, uuid } from '../locais/local.js';
import { Imei } from '../unidades-fisicas/imei.js';

export function hashReconciliacao(input: unknown) {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}
function listaIds(input: unknown): string[] {
  if (!Array.isArray(input))
    throw new ApplicationError('VALIDATION', 'Lista de unidades obrigatória.');
  const ids = input.map(uuid).sort();
  if (new Set(ids).size !== ids.length)
    throw new ApplicationError('VALIDATION', 'Unidades repetidas.');
  return ids;
}
export function comandoReconciliacao(input: unknown) {
  const body = objeto(input, [
    'base',
    'chaveIdempotencia',
    'justificativa',
    'locais',
    'naoEncontradas',
  ]);
  if (
    typeof body.base !== 'string' ||
    !/^[a-f0-9]{64}$/.test(body.base) ||
    !Array.isArray(body.locais)
  )
    throw new ApplicationError('VALIDATION', 'Conferência inválida.');
  const locais = body.locais
    .map((value: unknown) => {
      const l = objeto(value, ['localId', 'contagem', 'unidadesIds', 'novas']);
      if (
        typeof l.contagem !== 'number' ||
        !Number.isInteger(l.contagem) ||
        l.contagem < 0 ||
        l.contagem > 2147483647 ||
        !Array.isArray(l.novas)
      )
        throw new ApplicationError(
          'VALIDATION',
          'Contagem ou cadastro explícito inválido.',
        );
      const novas = l.novas.map((value: unknown) => {
        const nova = objeto(value, ['imeis']);
        const valores = nova.imeis === undefined ? [] : nova.imeis;
        if (!Array.isArray(valores))
          throw new ApplicationError('VALIDATION', 'IMEIs inválidos.');
        const imeis = valores.map((v: unknown) => Imei.criar(v).valor).sort();
        if (new Set(imeis).size !== imeis.length)
          throw new ApplicationError('VALIDATION', 'IMEIs repetidos.');
        return { imeis };
      });
      const unidadesIds = listaIds(l.unidadesIds);
      if (l.contagem !== unidadesIds.length + novas.length)
        throw new ApplicationError(
          'VALIDATION',
          'Contagem deve corresponder às unidades identificadas.',
        );
      return {
        localId: uuid(l.localId),
        contagem: l.contagem,
        unidadesIds,
        novas,
      };
    })
    .sort((a, b) => a.localId.localeCompare(b.localId));
  const naoEncontradas = listaIds(body.naoEncontradas);
  const ids = [...naoEncontradas, ...locais.flatMap((l) => l.unidadesIds)];
  if (
    new Set(ids).size !== ids.length ||
    new Set(locais.map((l) => l.localId)).size !== locais.length ||
    locais.reduce((total, l) => total + l.contagem, 0) > 2147483647
  )
    throw new ApplicationError(
      'VALIDATION',
      'Distribuição repetida ou inválida.',
    );
  return {
    base: body.base,
    chaveIdempotencia: uuid(body.chaveIdempotencia),
    justificativa: texto(body.justificativa, 500),
    locais,
    naoEncontradas,
  };
}
export type ComandoReconciliacao = ReturnType<typeof comandoReconciliacao>;

/** Planeja diferenças de quantidade; não atribui identidades por ordem ou inferência. */
export function planejarMovimentosReconciliacao(
  anterior: number,
  posterior: number,
  locais: { localId: string; anterior: number; posterior: number }[],
) {
  const origens = locais
    .filter((l) => l.anterior > l.posterior)
    .map((l) => ({
      ...l,
      restante: l.anterior - l.posterior,
      atual: l.anterior,
    }));
  const destinos = locais
    .filter((l) => l.posterior > l.anterior)
    .map((l) => ({
      ...l,
      restante: l.posterior - l.anterior,
      atual: l.anterior,
    }));
  const realocacoes: {
    origemLocalId: string;
    destinoLocalId: string;
    quantidade: number;
    origemAnterior: number;
    origemPosterior: number;
    destinoAnterior: number;
    destinoPosterior: number;
  }[] = [];
  for (const origem of origens)
    for (const destino of destinos) {
      const quantidade = Math.min(origem.restante, destino.restante);
      if (!quantidade) continue;
      realocacoes.push({
        origemLocalId: origem.localId,
        destinoLocalId: destino.localId,
        quantidade,
        origemAnterior: origem.atual,
        origemPosterior: origem.atual - quantidade,
        destinoAnterior: destino.atual,
        destinoPosterior: destino.atual + quantidade,
      });
      origem.restante -= quantidade;
      destino.restante -= quantidade;
      origem.atual -= quantidade;
      destino.atual += quantidade;
    }
  const ajustes: {
    localId: string;
    quantidade: number;
    sentido: 'AUMENTO' | 'REDUCAO';
    anterior: number;
    posterior: number;
  }[] = [];
  let saldo = anterior;
  for (const local of [...origens, ...destinos]) {
    if (!local.restante) continue;
    const diferenca = local.posterior - local.atual;
    ajustes.push({
      localId: local.localId,
      quantidade: Math.abs(diferenca),
      sentido: diferenca > 0 ? 'AUMENTO' : 'REDUCAO',
      anterior: saldo,
      posterior: saldo + diferenca,
    });
    saldo += diferenca;
  }
  if (saldo !== posterior)
    throw new ApplicationError(
      'CONFLICT',
      'Saldo total e distribuição de quantidades incompatíveis.',
    );
  return { realocacoes, ajustes };
}
export type PlanoMovimentosReconciliacao = ReturnType<
  typeof planejarMovimentosReconciliacao
>;
