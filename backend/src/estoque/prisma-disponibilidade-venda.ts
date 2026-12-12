import { Prisma } from '../generated/prisma/client.js';
import { composicaoCoerente } from './prisma-composicao-unidades.js';

// RC-01 já exige correspondência das unidades por classificação e local.
// Até a #85 não existe atribuição de reserva a local. Falhar fechado se o
// agregado indicar comprometimento que não possa ser atribuído com segurança.
export function locaisDisponiveis(empresaId: string, filialId: string) {
  return Prisma.sql`SELECT p.id AS produto_id, sl.local_id, sl.quantidade,
    p.nome, p.codigo_barras, p.preco_venda, p.controle_estoque, l.descricao
    FROM public.produtos p
    JOIN public.saldos_estoque se ON se.produto_id=p.id AND se.classificacao='PROPRIO_LOJA'
    JOIN public.saldos_locais sl ON sl.produto_id=p.id
    JOIN public.locais_estoque l ON l.id=sl.local_id
    WHERE p.empresa_id=${empresaId}::uuid AND p.filial_id=${filialId}::uuid
      AND p.excluido_em IS NULL AND l.ativo AND sl.quantidade>0
      AND se.quantidade_reservada=0 AND se.quantidade_disponivel>0
      AND se.quantidade_disponivel=(SELECT sum(f.quantidade) FROM public.saldos_locais f WHERE f.produto_id=p.id)
      AND (p.controle_estoque='QUANTIDADE' OR (p.controle_estoque='UNIDADES'
        AND ${composicaoCoerente(Prisma.sql`p.id`)}
        AND EXISTS (SELECT 1 FROM public.unidades_fisicas unidade
          WHERE unidade.produto_id=p.id AND unidade.local_atual_id=l.id
          AND unidade.conferida AND unidade.classificacao_atual='PROPRIO_LOJA')))`;
}

// Uma única fotografia para a contagem e a página, inclusive fora do intervalo.
export async function paginaDisponivel<T>(
  tx: Prisma.TransactionClient,
  { pagina, limite }: { pagina: number; limite: number },
  consulta: Prisma.Sql,
  ordem: Prisma.Sql,
) {
  const [resultado] = await tx.$queryRaw<{ itens: T[]; total: number }[]>`
    WITH elegiveis AS (${consulta})
    SELECT (SELECT count(*)::int FROM elegiveis) AS total,
      to_jsonb(ARRAY(SELECT to_jsonb(e) FROM elegiveis e ORDER BY ${ordem}
        LIMIT ${limite} OFFSET ${(pagina - 1) * limite})) AS itens`;
  return { ...resultado, pagina, limite };
}
