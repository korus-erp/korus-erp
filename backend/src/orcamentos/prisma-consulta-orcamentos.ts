import { Prisma } from '../generated/prisma/client.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import type { FiltrosOrcamento } from './filtros.js';

type Linha = {
  quantidade: bigint;
  id: string | null;
  filial: string;
  numero: bigint;
  criadoEm: Date;
  vendedor: string | null;
  versao: number;
  comercial: number | null;
  validadeAte: Date;
  revisaoAtiva: boolean;
  estado: string;
  total: string;
  clienteId: string | null;
  nome: string | null;
  documento: string | null;
};

export async function consultarPagina(
  tx: Prisma.TransactionClient,
  ctx: TenantAuthorizationContext,
  filtros: FiltrosOrcamento,
) {
  const {
    numero,
    nome,
    vendedor,
    documento,
    estado,
    criacao,
    validade,
    filialId,
    pagina,
    limite,
  } = filtros;
  const filiais =
    ctx.scope === 'FILIAL' ? [ctx.filialId] : [...ctx.activeFilialIds];
  const { sql, empty } = Prisma;
  // A identificação acompanha a edição emitida, mesmo se houver uma revisão em elaboração.
  // Só acessar o cadastro quando a transação já autorizou os filtros de Clientes.
  const rows = await tx.$queryRaw<Linha[]>`WITH autorizados AS MATERIALIZED (
    SELECT o.id, o.numero, o.criado_em, o.vendedor_id, o.empresa_id, f.nome AS filial
    FROM public.orcamentos o
    JOIN public.filiais f ON f.id=o.filial_id AND f.empresa_id=o.empresa_id AND f.ativa
    WHERE o.empresa_id=${ctx.empresaId}::uuid AND o.filial_id=ANY(${filiais}::uuid[])
      ${filialId ? sql`AND o.filial_id=${filialId}::uuid` : empty}
      ${numero ? sql`AND o.numero=${numero}` : empty}
      ${criacao ? sql`AND (o.criado_em AT TIME ZONE 'America/Sao_Paulo')::date=${criacao}::date` : empty}
  ), vendedores AS (
    SELECT * FROM public.korus_orcamentos_vendedores(ARRAY(SELECT DISTINCT vendedor_id FROM autorizados))
  ), atuais AS (
    SELECT o.id, o.numero, o.criado_em AS "criadoEm", o.filial, coalesce(v.vendedor, u.nome) AS vendedor,
      e.versao, v.comercial, v.validade_ate AS "validadeAte",
      e.versao > v.versao AND e.justificativa_descarte IS NULL AND e.justificativa_cancelamento IS NULL AS "revisaoAtiva",
      CASE WHEN e.justificativa_cancelamento IS NOT NULL THEN 'CANCELADO'
           WHEN v.comercial IS NULL THEN 'RASCUNHO'
           WHEN tentativa.estado = 'ATIVA' THEN 'EM_CONVERSAO'
           WHEN tentativa.estado = 'CONCLUIDA' THEN 'CONVERTIDO'
           WHEN v.validade_ate < CURRENT_TIMESTAMP THEN 'EXPIRADO' ELSE 'EMITIDO' END AS estado,
      coalesce(v.total,e.total)::text AS total, e.cliente_id AS "clienteId",
      v.cliente_nome AS nome, v.documento_mascarado AS documento
    FROM autorizados o
    JOIN LATERAL (
      SELECT versao, total, cliente_id, justificativa_descarte, justificativa_cancelamento
      FROM public.edicoes_orcamento WHERE orcamento_id=o.id ORDER BY versao DESC LIMIT 1
    ) e ON true
    LEFT JOIN LATERAL (
      SELECT versao, comercial, validade_ate, vendedor, cliente_nome, documento_mascarado, total
      FROM public.versoes_orcamento WHERE orcamento_id=o.id ORDER BY comercial DESC LIMIT 1
    ) v ON true
    LEFT JOIN public.conversoes_orcamento tentativa
      ON tentativa.orcamento_id=o.id AND tentativa.comercial=v.comercial
      AND tentativa.estado IN ('ATIVA','CONCLUIDA')
    LEFT JOIN vendedores u ON u.id=o.vendedor_id
    ${
      nome || documento
        ? sql`JOIN public.edicoes_orcamento origem
      ON origem.orcamento_id=o.id AND origem.versao=coalesce(v.versao,e.versao)
      JOIN public.clientes c ON c.empresa_id=o.empresa_id AND c.id=origem.cliente_id`
        : empty
    }
    WHERE true
      ${nome ? sql`AND strpos(lower(CASE WHEN v.comercial IS NULL THEN c.nome ELSE v.cliente_nome END), lower(${nome})) > 0` : empty}
      ${documento?.cpf ? sql`AND c.cpf=${documento.cpf}` : empty}
      ${documento?.cnpj ? sql`AND c.cnpj=${documento.cnpj}` : empty}
      ${validade ? sql`AND (v.validade_ate AT TIME ZONE 'America/Sao_Paulo')::date=${validade}::date` : empty}
  ), filtrados AS (
    SELECT * FROM atuais WHERE true
      ${vendedor ? sql`AND strpos(lower(vendedor),lower(${vendedor})) > 0` : empty}
      ${estado ? sql`AND estado=${estado}` : empty}
  )
  SELECT * FROM (SELECT count(*) AS quantidade FROM filtrados) contagem
  LEFT JOIN (SELECT * FROM filtrados ORDER BY "criadoEm" DESC, id DESC LIMIT ${limite} OFFSET ${(pagina - 1) * limite}) pagina ON true
  ORDER BY "criadoEm" DESC, id DESC`;
  return {
    pagina,
    limite,
    total: Number(rows[0].quantidade),
    itens: rows.flatMap((r) =>
      r.id
        ? [
            {
              id: r.id,
              numero: 'ORC-' + String(r.numero).padStart(6, '0'),
              criadoEm: r.criadoEm,
              vendedor: r.vendedor,
              versao: r.versao,
              estado: r.estado,
              total: r.total,
              clienteId: r.comercial ? null : r.clienteId,
              ...(ctx.scope === 'CONSOLIDATED' ? { filial: r.filial } : {}),
              ...(r.comercial
                ? {
                    versaoComercial: r.comercial,
                    validadeAte: r.validadeAte,
                    revisaoAtiva: r.revisaoAtiva,
                    historico: r.documento
                      ? { nome: r.nome, documento: r.documento }
                      : null,
                  }
                : {}),
            },
          ]
        : [],
    ),
  };
}
