import { Prisma } from '../generated/prisma/client.js';
import { composicaoCoerente } from './prisma-composicao-unidades.js';
import { reservaLocal } from './prisma-disponibilidade-venda.js';

/** Consulta informativa na transação de quem já autorizou Estoque na filial. */
export async function consultarSaldoLivreLoja(
  tx: Prisma.TransactionClient,
  { empresaId, filialId }: { empresaId: string; filialId: string },
  produtos: string[],
) {
  const rows = await tx.$queryRaw<
    { produtoId: string; saldoLivre: number | null }[]
  >`
    SELECT p.id AS "produtoId",
      CASE
        WHEN p.controle_estoque = 'QUANTIDADE' THEN (
          SELECT coalesce(sum(sl.quantidade - comprometido.reservado), 0)::int
          FROM public.saldos_locais sl
          JOIN public.locais_estoque l ON l.id = sl.local_id AND l.ativo
          ${reservaLocal}
          WHERE sl.produto_id = p.id
        )
        WHEN ${composicaoCoerente(Prisma.sql`p.id`, 'PROPRIO_LOJA')} THEN (
          SELECT count(*)::int
          FROM public.unidades_fisicas u
          JOIN public.locais_estoque l ON l.id = u.local_atual_id AND l.ativo
          WHERE u.produto_id = p.id AND u.conferida
            AND u.classificacao_atual = 'PROPRIO_LOJA'
            AND NOT EXISTS (
              SELECT 1 FROM public.reservas_venda r
              WHERE r.unidade_id = u.id AND r.estado = 'ATIVA'
            )
        )
        WHEN NOT EXISTS (
          SELECT 1 FROM public.saldos_estoque s
          WHERE s.produto_id = p.id AND s.classificacao = 'PROPRIO_LOJA'
            AND (s.quantidade_disponivel > 0 OR s.quantidade_reservada > 0)
        ) AND NOT EXISTS (
          SELECT 1 FROM public.saldos_locais sl
          WHERE sl.produto_id = p.id AND sl.quantidade > 0
        ) AND NOT EXISTS (
          SELECT 1 FROM public.unidades_fisicas u
          WHERE u.produto_id = p.id AND u.classificacao_atual = 'PROPRIO_LOJA'
        ) THEN 0
      END AS "saldoLivre"
    FROM public.produtos p
    WHERE p.empresa_id = ${empresaId}::uuid AND p.filial_id = ${filialId}::uuid
      AND p.id = ANY(${produtos}::uuid[]) AND p.excluido_em IS NULL
  `;
  return new Map(
    rows.map(({ produtoId, saldoLivre }) => [produtoId, saldoLivre]),
  );
}
