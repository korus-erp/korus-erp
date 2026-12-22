import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import {
  EmpresaDashboardRepository,
  type DadosEmpresaDashboard,
  type DiaDashboard,
  type MovimentoRecenteDashboard,
} from './empresa-dashboard.repository.js';

type ContagemProduto = { ativos: number; criados: number };
type ContagemMovimento = { total: number };
type ContagemSaldo = { total: bigint };
type ContagemFiliais = { total: number };
type SerieProduto = { dia: string; total: number };
type SerieMovimento = {
  dia: string;
  tipo: 'ENTRADA' | 'SAIDA' | 'AJUSTE';
  total: number;
};

@Injectable()
export class PrismaEmpresaDashboardRepository extends EmpresaDashboardRepository {
  constructor(
    private readonly transactions: AuthorizedTenantTransactionExecutor,
  ) {
    super();
  }

  consultar(
    context: TenantAuthorizationContext,
    periodoDias: number,
  ): Promise<DadosEmpresaDashboard> {
    return this.transactions.read(
      context,
      prismaTransactionOperation(async (tx, modulos) => {
        const catalogo = await modulos.possuiCapacidade('CATALOGO');
        const estoque = await modulos.possuiCapacidade('ESTOQUE');
        const empresaId = context.empresaId;
        const escopo =
          context.scope === 'FILIAL'
            ? Prisma.sql`AND f.id = ${context.filialId}::uuid`
            : Prisma.empty;
        const inicio = Prisma.sql`(((CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date - (${periodoDias} - 1)) AT TIME ZONE 'America/Sao_Paulo')`;
        const [filiais] = await tx.$queryRaw<ContagemFiliais[]>`
          SELECT count(*)::int AS total FROM public.filiais f
          WHERE f.empresa_id = ${empresaId}::uuid AND f.ativa ${escopo}`;
        const [produtos] = catalogo ? await tx.$queryRaw<ContagemProduto[]>`
        SELECT count(*) FILTER (WHERE p.excluido_em IS NULL)::int AS ativos,
          count(*) FILTER (WHERE p.created_at >= ${inicio})::int AS criados
        FROM public.produtos p
        JOIN public.filiais f ON f.id = p.filial_id AND f.empresa_id = p.empresa_id AND f.ativa
        WHERE p.empresa_id = ${empresaId}::uuid ${escopo}` : [];
        const [movimentos] = estoque ? await tx.$queryRaw<ContagemMovimento[]>`
        SELECT count(*)::int AS total FROM public.movimentos_estoque m
        JOIN public.filiais f ON f.id = m.filial_id AND f.empresa_id = m.empresa_id AND f.ativa
        WHERE m.empresa_id = ${empresaId}::uuid ${escopo}
          AND m.ocorrido_em >= ${inicio}` : [];
        const [saldo] = estoque ? await tx.$queryRaw<ContagemSaldo[]>`
        SELECT coalesce(sum(s.quantidade_disponivel), 0)::bigint AS total
        FROM public.saldos_estoque s
        JOIN public.filiais f ON f.id = s.filial_id AND f.empresa_id = s.empresa_id AND f.ativa
        WHERE s.empresa_id = ${empresaId}::uuid ${escopo}
          AND s.classificacao = 'PROPRIO_LOJA'` : [];
        const dias = catalogo || estoque ? await tx.$queryRaw<{ dia: string }[]>`
        SELECT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date - n, 'YYYY-MM-DD') AS dia
        FROM generate_series(${periodoDias - 1}, 0, -1) AS n` : [];
        const serieProdutos = catalogo ? await tx.$queryRaw<SerieProduto[]>`
        SELECT to_char(p.created_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS dia,
          count(*)::int AS total
        FROM public.produtos p
        JOIN public.filiais f ON f.id = p.filial_id AND f.empresa_id = p.empresa_id AND f.ativa
        WHERE p.empresa_id = ${empresaId}::uuid ${escopo}
          AND p.created_at >= ${inicio}
        GROUP BY 1` : [];
        const serieMovimentos = estoque ? await tx.$queryRaw<SerieMovimento[]>`
        SELECT to_char(m.ocorrido_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS dia,
          m.tipo::text AS tipo, count(*)::int AS total
        FROM public.movimentos_estoque m
        JOIN public.filiais f ON f.id = m.filial_id AND f.empresa_id = m.empresa_id AND f.ativa
        WHERE m.empresa_id = ${empresaId}::uuid ${escopo}
          AND m.ocorrido_em >= ${inicio}
        GROUP BY 1, 2` : [];
        const recentes = estoque ? await tx.$queryRaw<MovimentoRecenteDashboard[]>`
        SELECT m.id, p.nome AS produto, f.nome AS filial, m.tipo::text AS tipo,
          m.sentido::text AS sentido, m.quantidade, m.ocorrido_em AS "ocorridoEm"
        FROM public.movimentos_estoque m
        JOIN public.filiais f ON f.id = m.filial_id AND f.empresa_id = m.empresa_id AND f.ativa
        JOIN public.produtos p ON p.id = m.produto_id
          AND p.empresa_id = m.empresa_id AND p.filial_id = m.filial_id
        WHERE m.empresa_id = ${empresaId}::uuid ${escopo}
        ORDER BY m.ocorrido_em DESC, m.id DESC LIMIT 6` : undefined;
        const porDia = new Map<string, DiaDashboard>(
          dias.map(({ dia }) => [
            dia,
            { dia, ...(catalogo ? { produtos: 0 } : {}),
              ...(estoque ? { entradas: 0, saidas: 0, ajustes: 0 } : {}) },
          ]),
        );
        for (const item of serieProdutos) {
          const dia = porDia.get(item.dia);
          if (dia) dia.produtos = item.total;
        }
        for (const item of serieMovimentos) {
          const dia = porDia.get(item.dia);
          if (!dia) continue;
          if (item.tipo === 'ENTRADA') dia.entradas = item.total;
          else if (item.tipo === 'SAIDA') dia.saidas = item.total;
          else dia.ajustes = item.total;
        }
        return {
          periodoDias,
          filiaisAtivas: filiais.total,
          ...(produtos ? { produtosAtivos: produtos.ativos, produtosCriados: produtos.criados } : {}),
          ...(movimentos && saldo ? {
            movimentos: movimentos.total,
            unidadesDisponiveisLoja: Number(saldo.total),
            recentes,
          } : {}),
          ...(porDia.size ? { serie: [...porDia.values()] } : {}),
        };
      }),
    );
  }
}
