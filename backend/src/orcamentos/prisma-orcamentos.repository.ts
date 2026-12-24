import { EstoqueService } from '../estoque/estoque.service.js';
import { PrismaVendasTransaction } from '../vendas/prisma-vendas.repository.js';
import type { VendaProposta } from '../vendas/vendas.repository.js';
import { opcoesConferencia } from './prisma-conferencia.js';
import { consultarPagina } from './prisma-consulta-orcamentos.js';
import type { FiltrosOrcamento } from './filtros.js';
import {
  situacao,
  type Emissor,
  type Emissao,
  type Documento,
} from './emissao.js';
import { Injectable } from '@nestjs/common';
import type { Prisma, Orcamento } from '../generated/prisma/client.js';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import {
  prismaTransactionOperation,
  type AutorizacaoModular,
} from '../database/prisma-transaction-executors.js';
import { mascararDocumentoCliente } from '../clientes/cliente-dados.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { consultarSaldoLivreLoja } from '../estoque/prisma-saldo-livre-loja.js';
import {
  OrcamentosRepository,
  type OrcamentosTransaction,
  type Proposta,
} from './orcamentos.repository.js';
import type { pesquisa } from './rascunho.js';
import { referencia } from './precos.js';

const selecao = { id: true, nome: true, precoVenda: true };
function projetar({
  id,
  nome,
  precoVenda,
}: {
  id: string;
  nome: string;
  precoVenda: Prisma.Decimal;
}) {
  return { produtoId: id, nome, precoUnitario: precoVenda.toFixed(2) };
}
function resumo(
  o: Orcamento,
  e: {
    justificativaCancelamento: string | null;
    versao: number;
    total: Prisma.Decimal;
    clienteId: string | null;
  },
  nomes: Map<string, string>,
) {
  return {
    id: o.id,
    clienteId: e.clienteId,
    numero: 'ORC-' + String(o.numero).padStart(6, '0'),
    criadoEm: o.criadoEm,
    vendedor: nomes.get(o.vendedorId) ?? null,
    estado: e.justificativaCancelamento ? 'CANCELADO' : 'RASCUNHO',
    versao: e.versao,
    total: e.total.toFixed(2),
  };
}
class PrismaOrcamentosTransaction implements OrcamentosTransaction {
  readonly auditoria;
  private readonly leitura;
  private get escopo() {
    if (this.ctx.scope !== 'FILIAL')
      throw new ApplicationError(
        'AUTHORIZATION',
        'Selecione a filial de origem.',
      );
    return { empresaId: this.ctx.empresaId, filialId: this.ctx.filialId };
  }
  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly ctx: TenantAuthorizationContext,
    private readonly audit: PrismaAuditRepositoryFactory,
    private readonly motor: EstoqueService,
    private readonly modulos: AutorizacaoModular,
  ) {
    this.auditoria = audit.forTransaction(tx);
    this.leitura = {
      empresaId: ctx.empresaId,
      filialId:
        ctx.scope === 'FILIAL'
          ? ctx.filialId
          : { in: [...ctx.activeFilialIds] },
    };
  }
  async vendas(): Promise<VendaProposta> {
    if (this.ctx.scope !== 'FILIAL')
      throw new ApplicationError(
        'AUTHORIZATION',
        'Selecione a filial de origem.',
      );
    const { clientes } = await this.autorizarConferencia();
    return new PrismaVendasTransaction(
      this.tx,
      this.ctx,
      this.audit,
      this.motor,
      this.modulos,
      clientes,
    );
  }
  reciboConversao(chave: string) {
    return this.tx.conversaoOrcamento.findFirst({
      where: { ...this.escopo, conversorId: this.ctx.usuarioId, chave },
      select: { hash: true, vendaId: true },
    });
  }
  async conversaoExistente(orcamentoId: string) {
    return !!(await this.tx.conversaoOrcamento.findFirst({
      where: {
        ...this.escopo,
        orcamentoId,
        estado: { in: ['ATIVA', 'CONCLUIDA'] },
      },
      select: { vendaId: true },
    }));
  }
  async vincularConversao(
    orcamentoId: string,
    comercial: number,
    chave: string,
    hash: string,
    { vendaId, origens }: Awaited<ReturnType<VendaProposta['abrirProposta']>>,
  ) {
    const alvo = { ...this.escopo, vendaId, orcamentoId, comercial };
    // O runtime não pode escrever o estado nem o identificador da transação.
    await this.tx.$executeRaw`INSERT INTO public.conversoes_orcamento
      (venda_id, empresa_id, filial_id, orcamento_id, comercial, conversor_id, chave, hash)
      VALUES (${vendaId}::uuid, ${alvo.empresaId}::uuid, ${alvo.filialId}::uuid,
        ${orcamentoId}::uuid, ${comercial}, ${this.ctx.usuarioId}::uuid, ${chave}::uuid, ${hash})`;
    await this.tx.origemItemVenda.createMany({
      data: origens.map((o) => ({ ...alvo, ...o })),
    });
  }
  async autorizarConferencia() {
    await this.modulos.exigirCapacidade('ORCAMENTOS');
    await this.modulos.exigirCapacidade('CATALOGO');
    await this.modulos.exigirCapacidade('VENDAS_CAIXA');
    await this.modulos.exigirCapacidade('ESTOQUE');
    return { clientes: await this.modulos.possuiCapacidade('CLIENTES') };
  }
  opcoesConferencia(ids: string[]) {
    return opcoesConferencia(this.tx, this.escopo, ids);
  }
  async emissor() {
    const [emissor] = await this.tx.$queryRaw<
      Emissor[]
    >`SELECT * FROM public.korus_orcamento_emissor()`;
    if (!emissor)
      throw new ApplicationError('AUTHORIZATION', 'Emissor indisponível.');
    return emissor;
  }
  reciboEmissao(chave: string) {
    return this.tx.versaoOrcamento.findFirst({
      where: { ...this.escopo, autorId: this.ctx.usuarioId, chave },
      select: { orcamentoId: true, comercial: true, hash: true },
    });
  }
  async emitir(
    orcamentoId: string,
    versao: number,
    comercial: number,
    chave: string,
    hash: string,
    emissao: Emissao,
  ) {
    const alvo = { ...this.escopo, orcamentoId, comercial };
    const { itens, ...dados } = emissao;
    await this.tx.versaoOrcamento.create({
      data: {
        ...alvo,
        ...dados,
        versao,
        autorId: this.ctx.usuarioId,
        chave,
        hash,
      },
    });
    await this.tx.itemVersaoOrcamento.createMany({
      data: itens.map((item, index) => ({
        ...alvo,
        ...item,
        posicao: index + 1,
      })),
    });
  }
  async propostaEmitida(orcamentoId: string, comercial: number) {
    const v = await this.tx.versaoOrcamento.findFirstOrThrow({
      where: { ...this.escopo, orcamentoId, comercial },
      include: {
        edicao: { select: { clienteId: true } },
        itens: { orderBy: { posicao: 'asc' } },
      },
    });
    return {
      clienteId: v.edicao.clienteId,
      frete: v.frete.toFixed(2),
      subtotal: v.subtotal.toFixed(2),
      total: v.total.toFixed(2),
      observacoes: v.observacoes,
      itens: v.itens.map((i) => ({
        produtoId: i.produtoId,
        nome: i.nome,
        precoUnitario: i.precoUnitario.toFixed(2),
        total: i.total.toFixed(2),
        quantidade: i.quantidade,
        capturadoEm: i.capturadoEm,
        autorizadoAte: i.autorizadoAte,
      })),
    };
  }
  private autorizadoACancelar(vendedorId: string) {
    return (
      this.ctx.scope === 'FILIAL' &&
      (this.ctx.perfil === 'ADMINISTRADOR' || vendedorId === this.ctx.usuarioId)
    );
  }
  async documento(
    orcamentoId: string,
    comercial?: number,
  ): Promise<Documento | null> {
    const v = await this.tx.versaoOrcamento.findFirst({
      where: { ...this.leitura, orcamentoId, comercial },
      orderBy: { comercial: 'desc' },
      include: {
        edicao: {
          select: { orcamento: { select: { numero: true, vendedorId: true } } },
        },
        itens: { orderBy: { posicao: 'asc' } },
      },
    });
    if (!v) return null;
    const ultima = await this.tx.edicaoOrcamento.findFirstOrThrow({
      where: { ...this.leitura, orcamentoId },
      orderBy: { versao: 'desc' },
      select: {
        versao: true,
        justificativaDescarte: true,
        justificativaCancelamento: true,
      },
    });
    const substituida =
      comercial !== undefined &&
      !!(await this.tx.versaoOrcamento.findFirst({
        where: { ...this.leitura, orcamentoId, comercial: { gt: comercial } },
        select: { comercial: true },
      }));
    const verVenda =
      this.ctx.scope === 'FILIAL' &&
      (await this.modulos.possuiCapacidade('VENDAS_CAIXA'));
    const registros = await this.tx.conversaoOrcamento.findMany({
      where: { ...this.leitura, orcamentoId, comercial: v.comercial },
      orderBy: [{ criadaEm: 'asc' }, { vendaId: 'asc' }],
      select: {
        criadaEm: true,
        estado: true,
        vendaId: verVenda,
        conversorId: verVenda,
        venda: verVenda && { select: { estado: true } },
      },
    });
    const tentativas = registros.map(
      ({ criadaEm, estado, vendaId, venda, conversorId }) => ({
        criadaEm,
        estado,
        ...(verVenda ? { vendaId } : {}),
        ...(verVenda && estado === 'ATIVA' &&
        (this.ctx.perfil === 'ADMINISTRADOR' || this.ctx.usuarioId === conversorId)
          ? { podeRetomar: true }
          : {}),
        // A situação comercial de um carrinho aberto é calculada pelo PDV.
        ...(verVenda && estado !== 'ATIVA'
          ? { situacaoVenda: venda.estado }
          : {}),
      }),
    );
    const vinculada = tentativas.find((t) => t.estado !== 'ENCERRADA');
    const estado = ultima.justificativaCancelamento
      ? 'CANCELADO'
      : substituida
        ? 'SUBSTITUIDA'
        : vinculada?.estado === 'ATIVA'
          ? 'EM_CONVERSAO'
          : vinculada?.estado === 'CONCLUIDA'
            ? 'CONVERTIDO'
            : situacao(v.validadeAte, new Date());
    return {
      id: orcamentoId,
      numero: 'ORC-' + String(v.edicao.orcamento.numero).padStart(6, '0'),
      versao: v.versao,
      versaoComercial: v.comercial,
      versaoAtual: ultima.versao,
      revisaoAtiva:
        estado !== 'CANCELADO' &&
        !substituida &&
        ultima.versao > v.versao &&
        ultima.justificativaDescarte === null,
      estado,
      ...(tentativas.length ? { tentativas } : {}),
      ...(estado === 'CANCELADO' && substituida ? { substituida: true } : {}),
      podeCancelar:
        estado === 'EMITIDO' &&
        this.autorizadoACancelar(v.edicao.orcamento.vendedorId),
      emitidoEm: v.emitidoEm,
      validadeAte: v.validadeAte,
      vendedor: v.vendedor,
      responsavel: v.responsavel,
      empresa: v.empresa,
      filial: v.filial,
      endereco: v.endereco,
      contato: v.contato,
      cnpj: v.cnpj,
      clienteVinculado: !!v.documentoMascarado,
      cliente: v.documentoMascarado
        ? { nome: v.clienteNome, documento: v.documentoMascarado }
        : null,
      condicoes: v.condicoes,
      observacoes: v.observacoes,
      frete: v.frete.toFixed(2),
      subtotal: v.subtotal.toFixed(2),
      total: v.total.toFixed(2),
      itens: v.itens.map((i) => ({
        nome: i.nome,
        atributos: i.atributos,
        quantidade: i.quantidade,
        precoUnitario: i.precoUnitario.toFixed(2),
        total: i.total.toFixed(2),
      })),
    };
  }
  async validarCliente(id: string) {
    await this.modulos.exigirCapacidade('CLIENTES');
    const cliente = await this.tx.cliente.findFirst({
      where: { id, empresaId: this.ctx.empresaId },
      select: { id: true },
    });
    if (!cliente)
      throw new ApplicationError('NOT_FOUND', 'Cliente indisponível.');
  }
  async clientes(ids: string[]) {
    const resultado = new Map<
      string,
      { id: string; nome: string | null; documento: string }
    >();
    if (!ids.length || !(await this.modulos.possuiCapacidade('CLIENTES')))
      return resultado;
    const rows = await this.tx.cliente.findMany({
      where: { empresaId: this.ctx.empresaId, id: { in: ids } },
      select: { id: true, nome: true, cpf: true, cnpj: true },
    });
    for (const { id, nome, cpf, cnpj } of rows)
      resultado.set(id, {
        id,
        nome,
        documento: mascararDocumentoCliente(cpf ?? cnpj!),
      });
    return resultado;
  }
  async bloquear(escopo: string) {
    await this.tx
      .$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${escopo},161))`;
  }
  recibo(chave: string) {
    return this.tx.edicaoOrcamento.findFirst({
      where: { ...this.escopo, autorId: this.ctx.usuarioId, chave },
      select: { orcamentoId: true, versao: true, hash: true },
    });
  }
  private async vendedores(ids: string[]) {
    const rows = await this.tx.$queryRaw<
      { id: string; nome: string }[]
    >`SELECT * FROM public.korus_orcamentos_vendedores(${ids}::uuid[])`;
    return new Map(rows.map((r) => [r.id, r.nome]));
  }
  async listar(filtros: FiltrosOrcamento) {
    if (filtros.nome || filtros.documento)
      await this.modulos.exigirCapacidade('CLIENTES');
    return consultarPagina(this.tx, this.ctx, filtros);
  }
  async produtos({
    busca,
    produtoIds,
    pagina,
    limite,
  }: ReturnType<typeof pesquisa>) {
    const where: Prisma.ProdutoWhereInput = {
      ...this.escopo,
      excluidoEm: null,
      id: produtoIds ? { in: produtoIds } : undefined,
      nome: { contains: busca.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' },
    };
    const total = await this.tx.produto.count({ where });
    const rows = await this.tx.produto.findMany({
      where,
      select: selecao,
      orderBy: [{ nome: 'asc' }, { id: 'asc' }],
      take: limite,
      skip: (pagina - 1) * limite,
    });
    return {
      pagina,
      limite,
      total,
      itens: rows
        .map(projetar)
        .map((p) => ({ ...p, referencia: referencia(p) })),
    };
  }
  async catalogo(ids: string[], bloquear = false) {
    if (!ids.length) return [];
    if (bloquear) {
      const { empresaId, filialId } = this.escopo;
      await this.tx.$queryRaw`SELECT id FROM public.produtos
        WHERE empresa_id=${empresaId}::uuid AND filial_id=${filialId}::uuid
          AND id=ANY(${ids}::uuid[]) ORDER BY id FOR SHARE`;
    }
    const rows = await this.tx.produto.findMany({
      where: { ...this.escopo, excluidoEm: null, id: { in: ids } },
      select: {
        ...selecao,
        marca: true,
        modelo: true,
        cor: true,
        armazenamento: true,
        condicao: true,
        bateria: true,
        garantia: true,
      },
    });
    const capturadoEm = new Date();
    return rows.map((p) => ({
      ...projetar(p),
      capturadoEm,
      atributos: [
        p.marca,
        p.modelo,
        p.cor,
        p.armazenamento,
        p.condicao,
        p.bateria && 'Bateria: ' + p.bateria,
        p.garantia && 'Garantia: ' + p.garantia,
      ].filter((valor): valor is string => !!valor),
    }));
  }
  async saldosLivres(ids: string[]) {
    if (!ids.length || !(await this.modulos.possuiCapacidade('ESTOQUE')))
      return new Map<string, number | null>();
    return consultarSaldoLivreLoja(this.tx, this.escopo, ids);
  }
  async consultar(orcamentoId: string, versao?: number) {
    const e = await this.tx.edicaoOrcamento.findFirst({
      where: { ...this.leitura, orcamentoId, versao },
      orderBy: { versao: 'desc' },
      include: { orcamento: true, itens: { orderBy: { posicao: 'asc' } } },
    });
    if (!e)
      throw new ApplicationError('NOT_FOUND', 'Orçamento não encontrado.');
    return {
      ...resumo(
        e.orcamento,
        e,
        await this.vendedores([e.orcamento.vendedorId]),
      ),
      podeCancelar: this.autorizadoACancelar(e.orcamento.vendedorId),
      observacoes: e.observacoes,
      frete: e.frete.toFixed(2),
      subtotal: e.subtotal.toFixed(2),
      itens: e.itens.map((i) => ({
        produtoId: i.produtoId,
        nome: i.nome,
        quantidade: i.quantidade,
        precoUnitario: i.precoUnitario.toFixed(2),
        total: i.total.toFixed(2),
        capturadoEm: i.capturadoEm,
        autorizadoAte: undefined,
      })),
    };
  }
  async salvar(
    id: string | undefined,
    versao: number,
    chave: string,
    hash: string,
    proposta: Proposta & {
      clienteId: string | null;
      justificativaDescarte?: string;
      justificativaCancelamento?: string;
    },
  ) {
    let orcamentoId = id;
    if (!orcamentoId) {
      const [row] = await this.tx.$queryRaw<
        { numero: bigint }[]
      >`SELECT public.korus_orcamento_proximo_numero() AS numero`;
      orcamentoId = (
        await this.tx.orcamento.create({
          data: {
            ...this.escopo,
            vendedorId: this.ctx.usuarioId,
            numero: row.numero,
          },
        })
      ).id;
    }
    const { itens, ...valores } = proposta;
    const alvo = { ...this.escopo, orcamentoId, versao };
    await this.tx.edicaoOrcamento.create({
      data: { ...alvo, ...valores, autorId: this.ctx.usuarioId, chave, hash },
    });
    await this.tx.itemOrcamento.createMany({
      data: itens.map((i, index) => ({
        ...alvo,
        produtoId: i.produtoId,
        nome: i.nome,
        quantidade: i.quantidade,
        capturadoEm: i.capturadoEm,
        precoUnitario: i.precoUnitario,
        total: i.total,
        posicao: index + 1,
      })),
    });
    return orcamentoId;
  }
}

@Injectable()
export class PrismaOrcamentosRepository extends OrcamentosRepository {
  constructor(
    private readonly executor: AuthorizedTenantTransactionExecutor,
    private readonly motor: EstoqueService,
    private readonly audit: PrismaAuditRepositoryFactory,
  ) {
    super();
  }
  transaction<T>(
    ctx: TenantAuthorizationContext,
    fn: (tx: OrcamentosTransaction) => Promise<T>,
    escrita = false,
  ) {
    const op = prismaTransactionOperation(async (tx, modulos) => {
      await modulos.exigirCapacidade('ORCAMENTOS');
      await modulos.exigirCapacidade('CATALOGO');
      return fn(
        new PrismaOrcamentosTransaction(
          tx,
          ctx,
          this.audit,
          this.motor,
          modulos,
        ),
      );
    });
    return escrita
      ? this.executor.write(ctx, op)
      : this.executor.read(ctx, op, {
          sqlReadOnly: true,
          consistentSnapshot: true,
        });
  }
}
