import type { Prisma } from '../generated/prisma/client.js';
import { locaisDisponiveis } from '../estoque/prisma-disponibilidade-venda.js';
import type { LocalConferencia } from './orcamentos.repository.js';

export async function opcoesConferencia(
  tx: Prisma.TransactionClient,
  escopo: { empresaId: string; filialId: string },
  produtos: string[],
) {
  const caixas = await tx.caixa.findMany({
    where: { ...escopo, fechadoEm: null },
    select: { id: true, abertaEm: true },
    orderBy: [{ abertaEm: 'asc' }, { id: 'asc' }],
  });
  const catalogo = await tx.produto.findMany({
    where: { ...escopo, id: { in: produtos }, excluidoEm: null },
    select: { id: true, precoVenda: true, controleEstoque: true },
  });
  const locais = await tx.$queryRaw<LocalConferencia[]>`
    SELECT l.produto_id AS "produtoId", l.local_id AS "localId", l.descricao,
      l.disponivel, ARRAY(
        SELECT u.id FROM public.unidades_fisicas u
        WHERE l.controle_estoque = 'UNIDADES' AND u.produto_id = l.produto_id
          AND u.local_atual_id = l.local_id AND u.conferida
          AND u.classificacao_atual = 'PROPRIO_LOJA'
          AND NOT EXISTS (SELECT 1 FROM public.reservas_venda r
            WHERE r.unidade_id = u.id AND r.estado = 'ATIVA')
        ORDER BY u.id
      ) AS unidades
    FROM (${locaisDisponiveis(escopo.empresaId, escopo.filialId)}) l
    WHERE l.produto_id = ANY(${produtos}::uuid[])
    ORDER BY l.descricao,l.local_id`;
  return {
    caixas,
    locais,
    catalogo: catalogo.map((p) => ({
      id: p.id,
      controle: p.controleEstoque,
      preco: p.precoVenda.toFixed(2),
    })),
  };
}
