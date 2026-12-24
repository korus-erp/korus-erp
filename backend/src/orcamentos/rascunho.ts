import { ApplicationError } from '../common/errors/application-error.js';
import {
  normalizarJustificativaPreco,
  resolverPreco,
  type Captura,
  type PrecoAnterior,
  type ContextoPreco,
  type EscolhaPreco,
} from './precos.js';

function invalido(): never {
  throw new ApplicationError('VALIDATION', 'Dados de orçamento inválidos.');
}
export function conflito(): never {
  throw new ApplicationError('CONFLICT', 'Revise a proposta e o catálogo.');
}
export function uuid(id: unknown) {
  if (
    typeof id !== 'string' ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
  )
    invalido();
  return id.toLowerCase();
}
export function campos(input: unknown, permitidos: string[]) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !permitidos.includes(k))
  )
    invalido();
  return input as Record<string, unknown>;
}
export function inteiro(n: unknown, max = 2147483647) {
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > max)
    invalido();
  return n;
}
export function paginacao(input: unknown) {
  const { pagina = '1', limite = '20' } = campos(input, ['pagina', 'limite']);
  const valor = (n: unknown, max?: number) =>
    inteiro(
      typeof n === 'string' && /^[1-9]\d{0,9}$/.test(n) ? Number(n) : n,
      max,
    );
  const tamanho = valor(limite, 100);
  return {
    pagina: valor(pagina, Math.floor(2147483647 / tamanho)),
    limite: tamanho,
  };
}
export function pesquisa(input: unknown) {
  const {
    busca = '',
    produtoIds,
    ...p
  } = campos(input, ['pagina', 'limite', 'busca', 'produtoIds']);
  if (typeof busca !== 'string' || busca.length > 200 || /\p{Cc}/u.test(busca))
    invalido();
  if (
    produtoIds !== undefined &&
    (!Array.isArray(produtoIds) ||
      produtoIds.length < 1 ||
      produtoIds.length > 100)
  )
    invalido();
  return {
    ...paginacao(p),
    busca: busca.trim(),
    produtoIds: produtoIds ? [...new Set(produtoIds.map(uuid))] : undefined,
  };
}
function centavos(s: unknown) {
  if (typeof s !== 'string' || !/^\d{1,9}(?:\.\d+)?$/.test(s)) invalido();
  const [reais, fracao = ''] = s.split('.');
  const valor =
    BigInt(reais) * 100n + BigInt(fracao.padEnd(2, '0').slice(0, 2));
  if (valor === 99999999999n && /[1-9]/.test(fracao.slice(2))) invalido();
  return valor + (fracao[2] >= '5' ? 1n : 0n);
}
function dinheiro(n: bigint) {
  if (n >= 10n ** 30n) invalido();
  return String(n / 100n) + '.' + String(n % 100n).padStart(2, '0');
}
type Entrada = { produtoId: string; quantidade: number } & EscolhaPreco;
export function comando(input: unknown, editar: boolean) {
  const {
    chaveIdempotencia,
    itens,
    observacoes = null,
    frete = '0',
    versaoEsperada,
    clienteId,
    justificativaPreco,
  } = campos(input, [
    'clienteId',
    'chaveIdempotencia',
    'itens',
    'frete',
    'observacoes',
    ...(editar ? ['versaoEsperada', 'justificativaPreco'] : []),
  ]);
  const justificativa = normalizarJustificativaPreco(justificativaPreco);
  if (!Array.isArray(itens) || !itens.length) invalido();
  const linhas = new Map<string, Entrada>();
  for (const item of itens) {
    const { produtoId, quantidade, referencia, escolhaPreco } = campos(item, [
      'produtoId',
      'quantidade',
      'referencia',
      ...(editar ? ['escolhaPreco'] : []),
    ]);
    const id = uuid(produtoId);
    if (
      referencia !== undefined &&
      (typeof referencia !== 'string' || !/^[a-f0-9]{64}$/.test(referencia))
    )
      invalido();
    if (
      escolhaPreco !== undefined &&
      (!referencia ||
        (escolhaPreco !== 'VIGENTE' && escolhaPreco !== 'ANTERIOR'))
    )
      invalido();
    const atual = linhas.get(id);
    if (
      (atual?.referencia && referencia && atual.referencia !== referencia) ||
      (atual?.escolhaPreco &&
        escolhaPreco &&
        atual.escolhaPreco !== escolhaPreco)
    )
      invalido();
    linhas.set(id, {
      produtoId: id,
      quantidade: inteiro((atual?.quantidade ?? 0) + inteiro(quantidade)),
      referencia: atual?.referencia ?? referencia,
      escolhaPreco: atual?.escolhaPreco ?? escolhaPreco,
    });
    if (linhas.size > 200) invalido();
  }
  if (observacoes !== null && typeof observacoes !== 'string') invalido();
  const texto = observacoes?.normalize('NFC').replace(/\r\n?/g, '\n') ?? null;
  if (texto && (Array.from(texto).length > 2000 || texto.includes('\0')))
    invalido();
  return {
    chaveIdempotencia: uuid(chaveIdempotencia),
    versaoEsperada: editar ? inteiro(versaoEsperada) : null,
    itens: Array.from(linhas.values()),
    frete: dinheiro(centavos(frete)),
    observacoes: texto,
    clienteId: clienteId == null ? clienteId : uuid(clienteId),
    justificativaPreco: justificativa,
  };
}
export type Comando = ReturnType<typeof comando>;
export function calcular(
  dados: Comando,
  catalogo: Captura[],
  anteriores: PrecoAnterior[] = [],
  contexto: ContextoPreco = {
    etapa: 'RASCUNHO',
    agora: new Date(),
    administrador: false,
  },
) {
  let subtotal = 0n;
  const excecoes: NonNullable<ReturnType<typeof resolverPreco>['excecao']>[] =
    [];
  const itens = dados.itens.map((linha) => {
    const anterior = anteriores.find((p) => p.produtoId === linha.produtoId);
    const { produto, excecao, autorizadoAte } = resolverPreco(
      linha,
      catalogo.find((p) => p.produtoId === linha.produtoId),
      anterior,
      contexto.etapa === 'EMISSAO' && anterior?.autorizadoAte
        ? {
            ...contexto,
            etapa: 'REVISAO',
            justificativa: dados.justificativaPreco,
          }
        : { ...contexto, justificativa: dados.justificativaPreco },
    );
    if (excecao) excecoes.push(excecao);
    const total = centavos(produto.precoUnitario) * BigInt(linha.quantidade);
    subtotal += total;
    return {
      produtoId: produto.produtoId,
      nome: produto.nome,
      precoUnitario: produto.precoUnitario,
      capturadoEm: produto.capturadoEm,
      autorizadoAte,
      quantidade: linha.quantidade,
      total: dinheiro(total),
    };
  });
  return {
    itens,
    subtotal: dinheiro(subtotal),
    frete: dados.frete,
    total: dinheiro(subtotal + centavos(dados.frete)),
    observacoes: dados.observacoes,
    excecoes,
  };
}
