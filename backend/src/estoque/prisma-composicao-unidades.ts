import { Prisma } from '../generated/prisma/client.js';
import { ApplicationError } from '../common/errors/application-error.js';
import type {
  ComposicaoUnidadesTransaction,
  PosicaoUnidade,
} from './composicao-unidades.js';

export function composicaoCoerente(
  produtoId: string | Prisma.Sql,
  classificacao?: 'PROPRIO_LOJA',
) {
  const saldos = classificacao
    ? Prisma.sql`AND s.classificacao = ${classificacao}::public.estoque_classificacao`
    : Prisma.empty;
  const unidades = classificacao
    ? Prisma.sql`AND u.classificacao_atual = ${classificacao}::public.estoque_classificacao`
    : Prisma.empty;
  const divergenciaTransito = classificacao
    ? Prisma.empty
    : Prisma.sql`s.quantidade_em_transito <> 0 OR`;
  return Prisma.sql`(EXISTS (SELECT 1 FROM public.reconciliacoes_estoque WHERE produto_id = ${produtoId}::uuid)
      AND NOT EXISTS (
        SELECT 1 FROM public.saldos_estoque s WHERE s.produto_id = ${produtoId}::uuid
        ${saldos}
        AND (${divergenciaTransito} s.quantidade_disponivel::bigint + s.quantidade_reservada <>
          (SELECT count(*) FROM public.unidades_fisicas u WHERE u.produto_id = s.produto_id AND u.classificacao_atual = s.classificacao)))
      AND NOT EXISTS (SELECT 1 FROM public.unidades_fisicas u WHERE u.produto_id = ${produtoId}::uuid AND u.classificacao_atual IS NOT NULL ${unidades}
        AND NOT EXISTS (SELECT 1 FROM public.saldos_estoque s WHERE s.produto_id = u.produto_id AND s.classificacao = u.classificacao_atual))
      AND NOT EXISTS (SELECT 1 FROM public.saldos_locais s WHERE s.produto_id = ${produtoId}::uuid AND s.quantidade <>
        (SELECT count(*) FROM public.unidades_fisicas u WHERE u.produto_id = s.produto_id AND u.local_atual_id = s.local_id ${unidades}))
      AND NOT EXISTS (SELECT 1 FROM public.unidades_fisicas u WHERE u.produto_id = ${produtoId}::uuid AND u.local_atual_id IS NOT NULL ${unidades}
        AND NOT EXISTS (SELECT 1 FROM public.saldos_locais s WHERE s.produto_id = u.produto_id AND s.local_id = u.local_atual_id)))`;
}

/** Não abre transação. O chamador já detém o lock do produto. */
export class PrismaComposicaoUnidades implements ComposicaoUnidadesTransaction {
  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly empresaId: string,
    private readonly filialId: string,
  ) {}

  async consultar(produtoId: string) {
    return this.tx.$queryRaw<
      PosicaoUnidade[]
    >`SELECT id, conferida, (SELECT item_id FROM public.reservas_venda r WHERE r.unidade_id=unidades_fisicas.id AND r.estado='ATIVA') AS "reservaItemId", classificacao_atual AS classificacao, local_atual_id AS "localId"
      FROM public.unidades_fisicas WHERE empresa_id = ${this.empresaId}::uuid
      AND filial_id = ${this.filialId}::uuid AND produto_id = ${produtoId}::uuid ORDER BY id`;
  }

  async coerente(produtoId: string) {
    const [row] = await this.tx.$queryRaw<
      { coerente: boolean }[]
    >`SELECT ${composicaoCoerente(produtoId)} AS coerente`;
    return row.coerente;
  }

  async consultarBase(produtoId: string) {
    const [produto] = await this.tx.$queryRaw<
      { controle: string }[]
    >`SELECT controle_estoque AS controle FROM public.produtos
      WHERE id = ${produtoId}::uuid AND empresa_id = ${this.empresaId}::uuid AND filial_id = ${this.filialId}::uuid AND excluido_em IS NULL`;
    if (!produto)
      throw new ApplicationError('NOT_FOUND', 'Produto não encontrado.');
    return {
      controle: produto.controle,
      coerente:
        produto.controle === 'UNIDADES'
          ? await this.coerente(produtoId)
          : false,
      unidades:
        produto.controle === 'UNIDADES' ? await this.consultar(produtoId) : [],
    };
  }
  async possuiConsumoOsPendente(produtoId: string, ids: string[]) {
    if (!ids.length) return false;
    const [row] = await this.tx.$queryRaw<{ pendente: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM unnest(ARRAY[${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}]::uuid[]) AS selecionada(id)
        JOIN public.ordens_servico_pecas_utilizadas uso
          ON selecionada.id = ANY(uso.unidades_ids)
        WHERE uso.empresa_id = ${this.empresaId}::uuid
          AND uso.filial_id = ${this.filialId}::uuid
          AND uso.produto_id = ${produtoId}::uuid
          AND NOT EXISTS (
            SELECT 1 FROM public.ordens_servico_pecas_conferencias conferencia
            WHERE conferencia.uso_id = uso.id
              AND conferencia.empresa_id = uso.empresa_id
              AND conferencia.filial_id = uso.filial_id
              AND conferencia.condicao = 'APTA'
              AND selecionada.id = ANY(conferencia.unidades_ids)
          )
      ) AS pendente`;
    return row.pendente;
  }
  async validarRetornoVenda(ids: string[]) {
    if (ids.length) {
      const [r] = await this.tx.$queryRaw<{ vendida: boolean }[]>`
        SELECT EXISTS(SELECT FROM unnest(${ids}::uuid[]) u WHERE public.korus_unidade_vendida(u)) AS vendida`;
      if (r.vendida)
        throw new ApplicationError(
          'CONFLICT',
          'Unidade vendida sem inspeção apta.',
        );
    }
  }
  async posicionar(
    produtoId: string,
    ids: string[],
    classificacao: 'PROPRIO_LOJA' | 'PROPRIO_TERCEIRO' | null,
    localId: string | null,
  ) {
    if (classificacao) await this.validarRetornoVenda(ids);
    if (
      ids.length &&
      (await this.tx.reservaVenda.count({
        where: {
          empresaId: this.empresaId,
          filialId: this.filialId,
          produtoId,
          estado: 'ATIVA',
          unidadeId: { in: ids },
          ...(localId ? { localId: { not: localId } } : {}),
        },
      }))
    )
      throw new ApplicationError('CONFLICT', 'Unidade reservada.');
    for (const id of [...ids].sort()) {
      const alterados = await this.tx
        .$executeRaw`UPDATE public.unidades_fisicas SET conferida = true,
        classificacao_atual = ${classificacao}::public.estoque_classificacao, local_atual_id = ${localId}::uuid, versao_estoque = gen_random_uuid()
        WHERE id = ${id}::uuid AND produto_id = ${produtoId}::uuid AND empresa_id = ${this.empresaId}::uuid AND filial_id = ${this.filialId}::uuid`;
      if (alterados !== 1)
        throw new ApplicationError('CONFLICT', 'Unidade indisponível.');
    }
  }
}
