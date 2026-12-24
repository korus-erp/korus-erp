import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client.js';
import type { AuditRepository } from '../audit/audit.repository.js';
import type { FilialAuthorizationContext } from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import type {
  ComandoComercial,
  configurarPolitica,
  filtroFila,
} from './venda.js';
import type { Item, Venda, Comercial } from './vendas.repository.js';
import {
  calcular,
  fotografar,
  padrao,
  subtotal,
  type Ajuste,
  type Politica,
} from './calculo-comercial.js';

type Configuracao = Exclude<
  ReturnType<typeof configurarPolitica>,
  { minutos: number }
>;
const ativas = ['PENDENTE', 'APROVADA'];
const espera = 'AGUARDANDO_APROVACAO_DESCONTO';

export class PrismaComercial {
  private readonly escopo;
  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly ctx: FilialAuthorizationContext,
    private readonly auditoria: AuditRepository,
  ) {
    this.escopo = { empresaId: ctx.empresaId, filialId: ctx.filialId };
  }

  async bloquearChave(
    chave: string,
    familia: 'VENDA' | 'COMERCIAL' | 'RESERVA',
  ) {
    await this.tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(
      hashtext(${this.ctx.empresaId}), hashtext(${'venda:' + chave}))) AS lock`;
    const [r] = await this.tx.$queryRaw<
      { conflito: boolean }[]
    >`SELECT public.korus_colisao_venda(${chave}::uuid,${familia}) AS conflito`;
    if (r.conflito)
      throw new ApplicationError('CONFLICT', 'Chave incompatível.');
  }

  async bloquearPolitica() {
    await this.tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock_shared(
      hashtext(${this.ctx.empresaId}),hashtext('politica-comercial'))) AS trava`;
  }

  async politicas() {
    const ultima = async (
      filialId: string | null,
    ): Promise<Politica | null> => {
      const p = await this.tx.politicaComercialVenda.findFirst({
        where: { empresaId: this.ctx.empresaId, filialId },
        orderBy: { versao: 'desc' },
        select: {
          id: true,
          versao: true,
          limiteDescontoPercentual: true,
          limiteAcrescimoPercentual: true,
        },
      });
      return (
        p && {
          id: p.id,
          versao: p.versao,
          limiteDescontoPercentual: p.limiteDescontoPercentual.toFixed(2),
          limiteAcrescimoPercentual: p.limiteAcrescimoPercentual.toFixed(2),
        }
      );
    };
    const empresa = (await ultima(null)) ?? padrao;
    const filial = await ultima(this.ctx.filialId);
    return { empresa, filial, efetiva: filial ?? empresa };
  }

  async configurar(c: Configuracao, hash: string) {
    const { empresaId, usuarioId } = this.ctx;
    const filialId = c.escopo === 'FILIAL' ? this.ctx.filialId : null;
    const {
      chaveIdempotencia: chave,
      limiteDescontoPercentual,
      limiteAcrescimoPercentual,
    } = c;
    const limites = { limiteDescontoPercentual, limiteAcrescimoPercentual };
    await this.tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(
      hashtext(${empresaId}),hashtext('politica-comercial'))) AS trava`;
    const recibo = await this.tx.politicaComercialVenda.findFirst({
      where: { empresaId, chave },
    });
    if (recibo) {
      if (
        recibo.usuarioId !== usuarioId ||
        recibo.hash !== hash ||
        recibo.filialId !== filialId
      )
        throw new ApplicationError('CONFLICT', 'Chave incompatível.');
      return {
        id: recibo.id,
        versao: recibo.versao,
        ...limites,
        repetida: true,
      };
    }
    const atual = await this.politicas();
    const antes = filialId ? atual.filial : atual.empresa;
    if ((antes?.versao ?? 0) !== c.versaoEsperada)
      throw new ApplicationError('CONFLICT', 'Política desatualizada.');
    const depois = {
      id: randomUUID(),
      versao: c.versaoEsperada + 1,
      ...limites,
    };
    const criado = await this.tx.politicaComercialVenda.createMany({
      data: [{ ...depois, empresaId, filialId, usuarioId, chave, hash }],
      skipDuplicates: true,
    });
    if (!criado.count)
      throw new ApplicationError('CONFLICT', 'Política incompatível.');
    await this.auditoria.append({
      ator: { tipo: 'USUARIO', usuarioId },
      acao: 'CONFIGURAR_POLITICA_COMERCIAL',
      entidade: 'POLITICA_COMERCIAL',
      entidadeId: depois.id,
      ...this.escopo,
      escopo: 'OPERACIONAL',
      resultado: 'SUCESSO',
      antes,
      depois: { ...depois, escopo: c.escopo },
    });
    return { ...depois, repetida: false };
  }

  async invalidar(vendaId: string, motivoInvalidacao: string) {
    const where = { ...this.escopo, vendaId, estado: { in: ativas } };
    const anterior = await this.tx.aprovacaoComercialVenda.findFirst({
      where,
      select: { id: true, estado: true },
    });
    if (!anterior) return;
    await this.tx.aprovacaoComercialVenda.update({
      where: { ...where, id: anterior.id },
      data: {
        estado: 'INVALIDADA',
        motivoInvalidacao,
        invalidadaEm: await this.agora(),
      },
      select: { id: true },
    });
    await this.auditoria.append({
      ator: { tipo: 'USUARIO', usuarioId: this.ctx.usuarioId },
      acao: 'INVALIDAR_APROVACAO',
      entidade: 'VENDA',
      entidadeId: vendaId,
      ...this.escopo,
      escopo: 'OPERACIONAL',
      resultado: 'SUCESSO',
      antes: anterior,
      depois: { estado: 'INVALIDADA', motivoInvalidacao },
    });
  }

  private async agora() {
    const [r] = await this.tx.$queryRaw<
      { agora: Date }[]
    >`SELECT date_trunc('milliseconds',clock_timestamp()) AS agora`;
    return r.agora;
  }

  private async avaliar(venda: Venda, itens: Item[]) {
    const vendaId = venda.id;
    const { efetiva: politica } = await this.politicas();
    const {
      versaoComercial,
      tipoAjuste,
      modalidade,
      valorAjuste,
      ajusteRejeitado,
    } = await this.tx.venda.findFirstOrThrow({
      where: { ...this.escopo, id: vendaId },
      select: {
        versaoComercial: true,
        tipoAjuste: true,
        modalidade: true,
        valorAjuste: true,
        ajusteRejeitado: true,
      },
    });
    const ajuste = tipoAjuste
      ? ({
          tipo: tipoAjuste,
          modalidade,
          valor: valorAjuste!.toFixed(2),
        } as Ajuste)
      : null;
    const origens = itens.some((i) => i.origem === 'ORCAMENTO')
      ? await this.tx.origemItemVenda.findMany({
          where: { ...this.escopo, vendaId },
          select: {
            precoCatalogo: true,
            item: { select: { precoUnitario: true } },
          },
        })
      : [];
    const calculo = calcular(
      subtotal(itens),
      ajuste,
      politica,
      origens.map(({ precoCatalogo, item }) => ({
        precoCatalogo: precoCatalogo.toFixed(2),
        precoUnitario: item.precoUnitario.toFixed(2),
      })),
    );
    const foto = fotografar(
      this.escopo,
      vendaId,
      versaoComercial,
      itens,
      calculo,
      politica,
    );
    const ultima = await this.tx.aprovacaoComercialVenda.findFirst({
      where: { ...this.escopo, vendaId },
      orderBy: { versaoVenda: 'desc' },
      select: {
        id: true,
        estado: true,
        hash: true,
        fotografia: true,
        politicaId: true,
        versaoPolitica: true,
        solicitanteId: true,
        versaoComercial: true,
      },
    });
    const vigente = !!venda.expiraEm && venda.expiraEm > (await this.agora());
    const obsoleta =
      !!ultima &&
      ativas.includes(ultima.estado) &&
      (!vigente ||
        ultima.hash !== foto.hash ||
        !isDeepStrictEqual(ultima.fotografia, foto.fotografia) ||
        ultima.politicaId !== politica.id ||
        ultima.versaoPolitica !== politica.versao ||
        ultima.versaoComercial !== versaoComercial);
    const estadoAprovacao = obsoleta ? 'INVALIDADA' : (ultima?.estado ?? null);
    const aprovacaoId =
      estadoAprovacao === 'APROVADA' || estadoAprovacao === 'PENDENTE'
        ? ultima!.id
        : null;
    const elegivelComercialmente =
      vigente &&
      itens.length > 0 &&
      !ajusteRejeitado &&
      venda.estado === 'EM_ANDAMENTO' &&
      (!calculo.exigeAprovacao || estadoAprovacao === 'APROVADA');
    const resultado: Comercial = {
      ...calculo,
      politica,
      versaoComercial,
      ajusteRejeitado,
      aprovacaoId,
      estadoAprovacao,
      elegivelComercialmente,
    };
    return { resultado, ultima, obsoleta, foto };
  }

  async detalhe(venda: Venda, itens: Item[]) {
    if (venda.concluidaEm) {
      const { comercial } = await this.tx.venda.findFirstOrThrow({
        where: { ...this.escopo, id: venda.id },
        select: { comercial: true },
      });
      return {
        ...(comercial as unknown as Comercial),
        elegivelComercialmente: false,
      };
    }
    return (await this.avaliar(venda, itens)).resultado;
  }

  async paraConclusao(venda: Venda, itens: Item[]) {
    const { resultado, obsoleta } = await this.avaliar(venda, itens);
    if (obsoleta && resultado.elegivelComercialmente) {
      await this.invalidar(venda.id, 'FOTOGRAFIA_OU_POLITICA');
    }
    return resultado;
  }

  async preparar(venda: Venda, itens: Item[]) {
    const { obsoleta } = await this.avaliar(venda, itens);
    if (!obsoleta) return venda;
    await this.invalidar(venda.id, 'FOTOGRAFIA_OU_POLITICA');
    if (venda.estado !== espera) return venda;
    await this.tx.venda.update({
      where: { ...this.escopo, id: venda.id },
      data: { estado: 'EM_ANDAMENTO' },
      select: { id: true },
    });
    return { ...venda, estado: 'EM_ANDAMENTO' as const };
  }

  async executar(venda: Venda, itens: Item[], c: ComandoComercial) {
    if (
      !venda.expiraEm ||
      (!itens.length && (c.acao !== 'AJUSTAR_VENDA' || c.ajuste))
    )
      throw new ApplicationError('CONFLICT', 'Carrinho sem reserva.');
    const vendaId = venda.id;
    const { usuarioId } = this.ctx;
    const data: Prisma.VendaUpdateInput = {
      versao: { increment: 1 },
      estado: 'EM_ANDAMENTO',
    };
    let autoaprovacao = false;
    if (c.acao === 'AJUSTAR_VENDA') {
      await this.invalidar(vendaId, 'REVISAO_AJUSTE');
      data.tipoAjuste = c.ajuste?.tipo ?? null;
      data.modalidade = c.ajuste?.modalidade ?? null;
      data.valorAjuste = c.ajuste?.valor ?? null;
      data.versaoComercial = { increment: 1 };
      data.ajusteRejeitado = false;
    } else {
      const { resultado, ultima, obsoleta, foto } = await this.avaliar(
        venda,
        itens,
      );
      const {
        politica,
        versaoComercial,
        ajuste,
        subtotal,
        valorMonetario,
        totalLiquido,
        limite,
      } = resultado;
      if (!ajuste || !resultado.exigeAprovacao || obsoleta)
        throw new ApplicationError('CONFLICT', 'Aprovação não aplicável.');
      if (c.acao === 'SOLICITAR_APROVACAO') {
        if (venda.estado !== 'EM_ANDAMENTO' || resultado.aprovacaoId)
          throw new ApplicationError('CONFLICT', 'Aprovação já existente.');
        await this.tx.aprovacaoComercialVenda.create({
          data: {
            id: randomUUID(),
            ...this.escopo,
            vendaId,
            versaoComercial,
            versaoVenda: venda.versao,
            ...foto,
            politicaId: politica.id,
            versaoPolitica: politica.versao,
            limite,
            subtotal,
            ...ajuste,
            valorMonetario,
            totalLiquido,
            solicitanteId: usuarioId,
            justificativa: c.justificativa,
          },
          select: { id: true },
        });
        data.estado = espera;
      } else {
        if (
          venda.estado !== espera ||
          ultima?.estado !== 'PENDENTE' ||
          ultima.id !== c.aprovacaoId
        )
          throw new ApplicationError('CONFLICT', 'Solicitação incompatível.');
        const aprovar = c.acao === 'APROVAR_AJUSTE';
        autoaprovacao = aprovar && ultima.solicitanteId === usuarioId;
        await this.tx.aprovacaoComercialVenda.update({
          where: { id: ultima.id, ...this.escopo, vendaId, estado: 'PENDENTE' },
          data: {
            estado: aprovar ? 'APROVADA' : 'REJEITADA',
            decisao: aprovar ? 'APROVAR' : 'REJEITAR',
            decisorId: usuarioId,
            decididaEm: await this.agora(),
            justificativaDecisao: c.justificativa,
            autoaprovacao,
          },
          select: { id: true },
        });
        data.ajusteRejeitado = !aprovar;
      }
    }
    await this.tx.venda.update({
      where: { ...this.escopo, id: vendaId, versao: venda.versao },
      data,
      select: { id: true },
    });
    return autoaprovacao;
  }

  async fila({ estado, pagina, limite }: ReturnType<typeof filtroFila>) {
    const { efetiva } = await this.politicas();
    const agora = await this.agora();
    const vencida = { venda: { expiraEm: { lte: agora } } };
    const anterior =
      efetiva.id === null
        ? [{ politicaId: { not: null } }]
        : [{ politicaId: null }, { politicaId: { not: efetiva.id } }];
    const where: Prisma.AprovacaoComercialVendaWhereInput = { ...this.escopo };
    if (estado === 'INVALIDADA')
      where.OR = [
        { estado },
        {
          estado: { in: ativas },
          venda: { concluidaEm: null },
          OR: [...anterior, vencida],
        },
      ];
    else {
      where.estado = estado;
      if (ativas.includes(estado)) {
        where.OR = [
          {
            politicaId: efetiva.id,
            versaoPolitica: efetiva.versao,
            venda: { expiraEm: { gt: agora }, concluidaEm: null },
          },
          { venda: { concluidaEm: { not: null } } },
        ];
      }
    }
    const rows = await this.tx.aprovacaoComercialVenda.findMany({
      where,
      orderBy: [{ solicitadaEm: 'asc' }, { id: 'asc' }],
      take: limite,
      skip: (pagina - 1) * limite,
      select: {
        id: true,
        vendaId: true,
        solicitanteId: true,
        solicitadaEm: true,
        fotografia: true,
        versaoVenda: true,
        venda: { select: { versao: true } },
        decisao: true,
        decisorId: true,
        autoaprovacao: true,
        decididaEm: true,
        invalidadaEm: true,
        motivoInvalidacao: true,
      },
    });
    const textos = await this.tx.$queryRaw<
      {
        id: string;
        justificativa: string;
        justificativaDecisao: string | null;
      }[]
    >`SELECT id,justificativa,justificativa_decisao AS "justificativaDecisao"
        FROM public.justificativas_fila_comercial WHERE id=ANY(${rows.map((row) => row.id)}::uuid[])`;
    const porId = new Map(textos.map((texto) => [texto.id, texto]));
    if (porId.size !== rows.length)
      throw new ApplicationError(
        'AUTHORIZATION',
        'Fila administrativa restrita.',
      );
    const itens = rows.map(({ venda, ...row }) => ({
      ...row,
      ...porId.get(row.id),
      versaoAtual: venda.versao,
      estado,
      politicaAtual: efetiva,
    }));
    return {
      itens,
      total: await this.tx.aprovacaoComercialVenda.count({ where }),
    };
  }
}
