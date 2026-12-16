import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';

/** Seleção explícita e canônica; ordem de apresentação não muda a operação. */
export function selecaoUnidades(input: unknown): string[] | undefined {
  if (input === undefined) return undefined;
  if (
    !Array.isArray(input) ||
    input.some((id: unknown) => typeof id !== 'string' || !isValidUuid(id))
  )
    throw new ApplicationError('VALIDATION', 'Seleção de unidades inválida.');
  const ids = (input as string[]).map((id) => id.toLowerCase()).sort();
  if (!ids.length || new Set(ids).size !== ids.length)
    throw new ApplicationError('VALIDATION', 'Seleção vazia ou repetida.');
  return ids;
}

export type PosicaoUnidade = {
  id: string;
  conferida: boolean;
  reservaItemId?: string | null;
  classificacao: 'PROPRIO_LOJA' | 'PROPRIO_TERCEIRO' | null;
  localId: string | null;
};

/** Participante na conexão do motor: valida antes de alterar saldos. */
export interface ComposicaoUnidadesTransaction {
  consultarBase(produtoId: string): Promise<{
    controle: string;
    coerente: boolean;
    unidades: PosicaoUnidade[];
  }>;
  validarRetornoVenda(ids: string[]): Promise<void>;
  possuiConsumoOsPendente(produtoId: string, ids: string[]): Promise<boolean>;
  posicionar(
    produtoId: string,
    ids: string[],
    classificacao: 'PROPRIO_LOJA' | 'PROPRIO_TERCEIRO' | null,
    localId: string | null,
  ): Promise<void>;
}

export function validarSelecaoUnidades(
  base: { controle: string; coerente: boolean; unidades: PosicaoUnidade[] },
  ids: string[] | undefined,
  quantidade: number,
  origem: {
    classificacao: 'PROPRIO_LOJA' | 'PROPRIO_TERCEIRO';
    localId: string | null;
  } | null,
  itemAtual?: string,
) {
  if (base.controle === 'QUANTIDADE') {
    if (ids !== undefined)
      throw new ApplicationError(
        'VALIDATION',
        'Produto não aceita seleção de unidades.',
      );
    return;
  }
  if (!ids || ids.length !== quantidade || !base.coerente)
    throw new ApplicationError(
      'CONFLICT',
      'Produto exige unidades explícitas e reconciliação coerente.',
    );
  const porId = new Map(base.unidades.map((u) => [u.id, u]));
  for (const id of ids) {
    const u = porId.get(id);
    if (
      !u ||
      (u.reservaItemId && u.reservaItemId !== itemAtual) ||
      (origem && !u.conferida) ||
      (origem
        ? u.classificacao !== origem.classificacao ||
          u.localId !== origem.localId
        : u.classificacao !== null)
    )
      throw new ApplicationError(
        'CONFLICT',
        'Seleção de unidades indisponível.',
      );
  }
}
