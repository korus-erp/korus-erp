import { ApplicationError } from '../common/errors/application-error.js';
import { campos, inteiro, uuid } from './rascunho.js';

export function entradaConferencia(input: unknown) {
  const { versaoEsperada, comercialEsperada, caixaId, distribuicao } = campos(
    input,
    ['versaoEsperada', 'comercialEsperada', 'caixaId', 'distribuicao'],
  );
  const versoes = {
    versaoEsperada: inteiro(versaoEsperada),
    comercialEsperada: inteiro(comercialEsperada),
  };
  if (caixaId === undefined && distribuicao === undefined)
    return { ...versoes, caixaId: undefined, distribuicao: undefined };
  if (!Array.isArray(distribuicao))
    throw new ApplicationError('VALIDATION', 'Distribuição inválida.');
  return {
    ...versoes,
    caixaId: uuid(caixaId),
    distribuicao: distribuicao.map((item: unknown) => {
      const {
        produtoId,
        localId,
        quantidade,
        unidades = [],
      } = campos(item, ['produtoId', 'localId', 'quantidade', 'unidades']);
      if (!Array.isArray(unidades))
        throw new ApplicationError('VALIDATION', 'Unidades inválidas.');
      return {
        produtoId: uuid(produtoId),
        localId: uuid(localId),
        quantidade: inteiro(quantidade),
        unidades: unidades.map(uuid),
      };
    }),
  };
}

type Local = { localId: string; disponivel: number; unidades: string[] };
type Item = {
  produtoId: string;
  controle: string | null;
  quantidade: number;
  locais: Local[];
};
type Alocacao = {
  produtoId: string;
  localId: string;
  quantidade: number;
  unidades: string[];
};

export function conferirDistribuicao(itens: Item[], linhas: Alocacao[]) {
  const livres = new Map(
    itens.flatMap((i) =>
      i.locais.map(
        (l) => [i.produtoId + l.localId, { item: i, local: l }] as const,
      ),
    ),
  );
  const usadas = new Set<string>();
  const somas = new Map<string, number>();
  for (const { produtoId, localId, quantidade, unidades } of linhas) {
    const chave = produtoId + localId;
    const alvo = livres.get(chave);
    if (!alvo || quantidade > alvo.local.disponivel) return false;
    livres.delete(chave);
    if (
      unidades.length !== (alvo.item.controle === 'UNIDADES' ? quantidade : 0)
    )
      return false;
    const permitidas = new Set(alvo.local.unidades);
    for (const id of unidades) {
      if (usadas.has(id) || !permitidas.has(id)) return false;
      usadas.add(id);
    }
    somas.set(produtoId, (somas.get(produtoId) ?? 0) + quantidade);
  }
  return itens.every((i) => somas.get(i.produtoId) === i.quantidade);
}

export function entradaConversao(input: unknown) {
  const {
    chaveIdempotencia,
    confirmado,
    prosseguirSemCliente = false,
    ...selecao
  } = campos(input, [
    'versaoEsperada',
    'comercialEsperada',
    'caixaId',
    'distribuicao',
    'chaveIdempotencia',
    'confirmado',
    'prosseguirSemCliente',
  ]);
  const dados = entradaConferencia(selecao);
  if (
    confirmado !== true ||
    typeof prosseguirSemCliente !== 'boolean' ||
    !dados.caixaId ||
    !dados.distribuicao?.length
  )
    throw new ApplicationError('VALIDATION', 'Confirme a seleção integral.');
  return {
    ...dados,
    caixaId: dados.caixaId,
    distribuicao: dados.distribuicao,
    chaveIdempotencia: uuid(chaveIdempotencia),
    prosseguirSemCliente,
  };
}
