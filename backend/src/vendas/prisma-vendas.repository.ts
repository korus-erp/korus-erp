import { inserirCliente } from '../clientes/inserir-cliente.js';
import { EstoqueService } from '../estoque/estoque.service.js';
import { PrismaPosVenda } from './prisma-pos-venda.js';
import { Cpf } from '../common/cpf.js';
import { Cnpj } from '../empresas/domain/cnpj.js';
import { chaveFilha, liquidar, ratear, type Conclusao } from './conclusao.js';
import { PrismaComercial } from './prisma-comercial.js';
import { subtotal, centavos, decimal } from './calculo-comercial.js';
import { clientePublico } from './venda.js';
import type { Item, LinhaProposta, VendaProposta } from './vendas.repository.js';
import type { ComandoComercial, filtroFila } from './venda.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import type { FilialAuthorizationContext } from '../authorization/authorization-context.js';
import type { CaixaPagamentoVendaParticipant } from '../caixa/caixa.repository.js';
import { PrismaCaixaTransaction } from '../caixa/prisma-caixa.repository.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { prismaTransactionOperation, type AutorizacaoModular } from '../database/prisma-transaction-executors.js';
import { randomUUID } from 'node:crypto';
import { PrismaEstoqueTransaction } from '../estoque/prisma-estoque.repository.js';
import {
  PrismaReservasVenda,
  exigirVigencia,
} from '../estoque/prisma-reservas-venda.js';
import type { Comando, ComandoItem, configurarPolitica } from './venda.js';
import {
  VendasRepository,
  type AlteracaoCliente,
  type IdentificacaoCliente,
  type Venda,
  type VendasTransaction,
  type Registro,
  type Filtro,
  type Pagina,
} from './vendas.repository.js';

const cabecalho = {
  id: true,
  caixaId: true,
  vendedorId: true,
  clienteId: true,
  estado: true,
  versao: true,
  criadaEm: true,
  expiraEm: true,
  concluidaEm: true,
} satisfies Prisma.VendaSelect;

export function valoresHistoricos(
  perfil: FilialAuthorizationContext['perfil'],
  preco: Prisma.Decimal,
  custo?: { precoCusto: Prisma.Decimal } | null,
) {
  const precoUnitario = preco.toFixed(2, Prisma.Decimal.ROUND_HALF_UP);
  if (perfil !== 'ADMINISTRADOR') return { precoUnitario };
  return {
    precoUnitario,
    precoCusto:
      custo?.precoCusto.toFixed(2, Prisma.Decimal.ROUND_HALF_UP) ?? null,
  };
}

function paginar({ pagina, limite }: Pagina) {
  return { skip: (pagina - 1) * limite, take: limite };
}

export class PrismaVendasTransaction
  implements VendasTransaction, VendaProposta
{
  readonly posVenda: PrismaPosVenda;
  readonly auditoria;
  readonly caixa: CaixaPagamentoVendaParticipant;
  private readonly escopo;
  private readonly comercial: PrismaComercial;
  private readonly reservas: PrismaReservasVenda;

  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly ctx: FilialAuthorizationContext,
    audit: PrismaAuditRepositoryFactory,
    motor: EstoqueService,
    private readonly modulos: AutorizacaoModular,
    readonly clientesHabilitados: boolean,
  ) {
    const { empresaId, filialId, usuarioId } = ctx;
    this.escopo = { empresaId, filialId };
    const estoque = new PrismaEstoqueTransaction(
      tx,
      empresaId,
      filialId,
      usuarioId,
      audit,
    );
    this.reservas = new PrismaReservasVenda(tx, this.escopo, estoque);
    this.auditoria = audit.forTransaction(tx);
    this.comercial = new PrismaComercial(tx, ctx, this.auditoria);
    this.caixa = new PrismaCaixaTransaction(
      tx,
      empresaId,
      filialId,
      usuarioId,
      audit,
    );
    this.posVenda = new PrismaPosVenda(
      tx,
      ctx,
      this.caixa,
      estoque,
      motor,
      this.auditoria,
    );
  }

  exigirClientes() {
    return this.modulos.exigirCapacidade('CLIENTES');
  }

  async buscarChave(chaveIdempotencia: string) {
    await this.comercial.bloquearChave(chaveIdempotencia, 'VENDA');
    return this.tx.chaveVenda.findFirst({
      where: { ...this.escopo, chaveIdempotencia },
      select: {
        acao: true,
        atorUsuarioId: true,
        hashConteudo: true,
        resultado: true,
        vendaId: true,
        estado: true,
        versao: true,
        clienteId: true,
        expiraEm: true,
      },
    });
  }

  async registrar(
    { chaveIdempotencia }: Pick<Comando, 'chaveIdempotencia'>,
    registro: Registro,
  ) {
    const result = await this.tx.chaveVenda.createMany({
      data: [
        {
          ...this.escopo,
          ...registro,
          resultado: registro.resultado as Prisma.InputJsonValue | undefined,
          chaveIdempotencia,
        },
      ],
      skipDuplicates: true,
    });
    if (!result.count)
      throw new ApplicationError('CONFLICT', 'Chave ou versão em uso.');
  }

  async criar(caixaId: string) {
    // Somente as colunas de abertura são graváveis pelo runtime.
    const [venda] = await this.tx.$queryRaw<Venda[]>`
      INSERT INTO public.vendas(id,empresa_id,filial_id,vendedor_id,caixa_id)
      VALUES(gen_random_uuid(),${this.ctx.empresaId}::uuid,${this.ctx.filialId}::uuid,
        ${this.ctx.usuarioId}::uuid,${caixaId}::uuid)
      RETURNING id,caixa_id AS "caixaId",vendedor_id AS "vendedorId",cliente_id AS "clienteId",
        estado,versao,criada_em AS "criadaEm",expira_em AS "expiraEm",concluida_em AS "concluidaEm"`;
    return venda;
  }

  async bloquearConversao(
    caixaId: string,
    linhas: Pick<LinhaProposta, 'produtoId' | 'localId' | 'unidades'>[],
  ) {
    await this.reservas.bloquearSelecao(linhas);
    await this.caixa.bloquearCaixaAberto(caixaId);
  }

  async abrirProposta(
    caixaId: string,
    clienteId: string | null,
    validade: Date,
    linhas: LinhaProposta[],
  ) {
    if (clienteId) await this.exigirClientes();
    if ((await this.reservas.agora()) > validade)
      throw new ApplicationError('CONFLICT', 'Proposta vencida.');
    const venda = await this.criar(caixaId);
    const vendaId = venda.id;
    let expiraEm: Date | null = null;
    const origens = [];
    for (const linha of linhas) {
      const { produtoId, unidades, precoCatalogo } = linha;
      const item = await this.inserirLinha(vendaId, linha);
      expiraEm = await this.reservas.ajustar(
        { ...item, unidadesIds: unidades.length ? unidades : undefined },
        expiraEm,
        async () => (await this.politica()).prazoReservaMinutos,
      );
      origens.push({ itemId: item.id, produtoId, precoCatalogo });
    }
    const agora = await this.reservas.agora();
    if (!expiraEm || agora > validade)
      throw new ApplicationError('CONFLICT', 'Proposta vencida.');
    exigirVigencia(expiraEm, agora);
    await this.tx.venda.update({
      where: { ...this.escopo, id: vendaId, versao: venda.versao },
      data: {
        clienteId,
        expiraEm,
        versao: { increment: 1 },
        versaoComercial: { increment: 1 },
      },
      select: { id: true },
    });
    return { vendaId, origens };
  }

  private async inserirLinha(
    vendaId: string,
    {
      produtoId,
      localId,
      quantidade,
      nome,
      controle,
      precoUnitario,
    }: Omit<LinhaProposta, 'precoCatalogo' | 'unidades'>,
  ) {
    const item = {
      id: randomUUID(),
      ...this.escopo,
      vendaId,
      produtoId,
      localId,
      quantidade,
    };
    await this.tx
      .$executeRaw`INSERT INTO public.itens_venda(id,empresa_id,filial_id,venda_id,produto_id,local_id,quantidade,nome_produto,controle_estoque,preco_unitario)
      VALUES(${item.id}::uuid,${item.empresaId}::uuid,${item.filialId}::uuid,${vendaId}::uuid,${produtoId}::uuid,${localId}::uuid,
      ${quantidade},${nome},${controle},${precoUnitario}::numeric)`;
    return item;
  }

  async consultar(id: string, bloquear = false) {
    let bloqueada = true;
    if (bloquear) {
      const locks = await this.tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM public.vendas WHERE id=${id}::uuid
        AND empresa_id=${this.ctx.empresaId}::uuid AND filial_id=${this.ctx.filialId}::uuid FOR UPDATE`;
      bloqueada = locks.length === 1;
    }
    const venda = await this.tx.venda.findFirst({
      where: { ...this.escopo, id },
      select: cabecalho,
    });
    if (!venda)
      throw new ApplicationError('NOT_FOUND', 'Venda não encontrada.');
    if (!bloqueada) {
      if (
        this.ctx.perfil !== 'ADMINISTRADOR' &&
        venda.vendedorId !== this.ctx.usuarioId
      )
        throw new ApplicationError(
          'AUTHORIZATION',
          'Carrinho de outro vendedor.',
        );
      throw new ApplicationError('CONFLICT', 'Carrinho encerrado.');
    }
    return venda;
  }

  async validarVigencia(venda: Venda) {
    if (venda.expiraEm)
      exigirVigencia(venda.expiraEm, await this.reservas.agora());
  }

  prepararConsumo(id: string, versao: number) {
    return this.reservas.prepararConsumo(id, versao);
  }

  async prepararEdicao(venda: Venda, comando: Comando) {
    await this.comercial.bloquearPolitica();
    await this.validarVigencia(venda);
    // Uma decisão obsoleta é rejeitada sem iniciar uma invalidação que seria revertida.
    if ('aprovacaoId' in comando) return venda;
    return this.comercial.preparar(
      venda,
      (await this.carrinho(venda.id, false)).itens,
    );
  }

  detalheComercial(venda: Venda, itens: Item[]) {
    return this.comercial.detalhe(venda, itens);
  }

  async validarElegibilidadeComercial(id: string) {
    const venda = await this.consultar(id, true);
    await this.comercial.bloquearPolitica();
    const resultado = await this.detalheComercial(
      venda,
      (await this.carrinho(id, false)).itens,
    );
    await this.validarVigencia(venda);
    if (venda.estado !== 'EM_ANDAMENTO' || !resultado.elegivelComercialmente)
      throw new ApplicationError(
        'CONFLICT',
        'Venda comercialmente inelegível.',
      );
    return resultado;
  }

  fila(filtro: ReturnType<typeof filtroFila>) {
    return this.comercial.fila(filtro);
  }

  async executarComercial(atual: Venda, comando: ComandoComercial) {
    const { itens } = await this.carrinho(atual.id, false);
    const autoaprovacao = await this.comercial.executar(atual, itens, comando);
    const venda = await this.consultar(atual.id);
    return {
      venda,
      resultado: await this.detalheComercial(venda, itens),
      autoaprovacao,
    };
  }

  async politica() {
    const ultima = (filialId: string | null) =>
      this.tx.politicaReserva.findFirst({
        where: { empresaId: this.ctx.empresaId, filialId },
        orderBy: { versao: 'desc' },
        select: { minutos: true, versao: true },
      });
    const empresa = (await ultima(null)) ?? { minutos: 15, versao: 0 };
    const filial = await ultima(this.ctx.filialId);
    return {
      empresa,
      filial,
      comercial: await this.comercial.politicas(),
      prazoReservaMinutos: filial?.minutos ?? empresa.minutos,
    };
  }

  async configurar(
    comando: ReturnType<typeof configurarPolitica>,
    hash: string,
  ) {
    const reserva = 'minutos' in comando;
    await this.comercial.bloquearChave(
      comando.chaveIdempotencia,
      reserva ? 'RESERVA' : 'COMERCIAL',
    );
    if (!reserva) return this.comercial.configurar(comando, hash);
    const { empresaId, usuarioId } = this.ctx;
    const filialId = comando.escopo === 'FILIAL' ? this.ctx.filialId : null;
    const { minutos, chaveIdempotencia: chave } = comando;
    await this.tx
      .$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${empresaId}),hashtext('politica-reserva'))) AS trava`;
    const anterior = await this.tx.politicaReserva.findFirst({
      where: { empresaId, chave },
    });
    if (anterior) {
      if (
        anterior.usuarioId !== usuarioId ||
        anterior.hash !== hash ||
        anterior.filialId !== filialId
      )
        throw new ApplicationError('CONFLICT', 'Chave incompatível.');
      return { versao: anterior.versao, minutos, repetida: true };
    }
    const atual = await this.politica();
    const antes = filialId ? atual.filial : atual.empresa;
    if ((antes?.versao ?? 0) !== comando.versaoEsperada)
      throw new ApplicationError('CONFLICT', 'Política desatualizada.');
    const versao = comando.versaoEsperada + 1;
    const gravado = await this.tx.politicaReserva.createMany({
      data: [{ empresaId, filialId, usuarioId, chave, minutos, versao, hash }],
      skipDuplicates: true,
    });
    if (!gravado.count)
      throw new ApplicationError('CONFLICT', 'Política ou chave incompatível.');
    await this.auditoria.append({
      ator: { tipo: 'USUARIO', usuarioId },
      acao: 'CONFIGURAR_PRAZO_RESERVA',
      entidade: 'POLITICA_RESERVA',
      entidadeId: filialId ?? empresaId,
      empresaId,
      filialId: this.ctx.filialId,
      escopo: 'OPERACIONAL',
      resultado: 'SUCESSO',
      antes,
      depois: { escopo: comando.escopo, versao, minutos },
    });
    return { versao, minutos, repetida: false };
  }

  async concluir(atual: Venda, comando: Conclusao, hashConteudo: string) {
    const { id: vendaId, caixaId, clienteId } = atual;
    if (clienteId) {
      const cliente = await this.tx.cliente.findFirst({
        where: { id: clienteId, empresaId: this.ctx.empresaId },
        select: { cpf: true, cnpj: true },
      });
      if (cliente?.cpf) Cpf.from(cliente.cpf);
      else if (cliente?.cnpj) Cnpj.from(cliente.cnpj);
      else throw new ApplicationError('CONFLICT', 'Cadastro indisponível.');
    }
    await this.comercial.bloquearPolitica();
    const { itens } = await this.carrinho(vendaId, false);
    const comercial = await this.comercial.paraConclusao(atual, itens);
    if (!comercial.elegivelComercialmente)
      throw new ApplicationError(
        'CONFLICT',
        'Venda comercialmente inelegível.',
      );

    // Os outros comandos de estoque e caixa também disputam a chave antes do recurso.
    const estoque = new Map(
      itens.map((i) => [
        i.id,
        chaveFilha(comando.chaveIdempotencia, 'estoque', i.id),
      ]),
    );
    const caixa = comando.pagamentos.map((_, i) =>
      chaveFilha(comando.chaveIdempotencia, 'caixa', i + 1),
    );
    for (const chave of [...estoque.values(), ...caixa].sort())
      await this.caixa.bloquearChaveIdempotencia(chave);
    const reservas = await this.prepararConsumo(vendaId, atual.versao);
    await this.caixa.bloquearCaixaAberto(caixaId);
    const concluidaEm = await this.reservas.agora();
    exigirVigencia(atual.expiraEm, concluidaEm);
    const { dinheiroRecebido, troco, pagamentos } = liquidar(
      comercial.totalLiquido,
      comando.pagamentos,
    );
    const rateios = ratear(itens, comercial);
    const movimentosEstoque = await this.reservas.consumir(
      reservas,
      concluidaEm,
      estoque,
      hashConteudo,
    );
    const linhas = [];
    for (const p of pagamentos) {
      const id = randomUUID();
      const movimentoId =
        p.liquido === '0.00'
          ? null
          : await this.caixa.registrarPagamentoVenda({
              vendaId,
              caixaId,
              pagamentoId: id,
              meio: p.meio,
              valor: p.liquido,
              hashConteudo,
              chaveIdempotencia: caixa[p.ordem - 1],
            });
      linhas.push({ ...p, id, movimentoId });
    }
    if (linhas.length)
      await this.tx.pagamentoVenda.createMany({
        data: linhas.map((p) => ({ ...this.escopo, vendaId, caixaId, ...p })),
      });
    for (const { itemId, ajusteRateado, liquido, unidades } of rateios) {
      await this.tx.itemVenda.update({
        where: { ...this.escopo, id: itemId, vendaId },
        data: { ajusteRateado, liquido },
        select: { id: true },
      });
      for (const u of unidades) {
        await this.tx.itemVendaUnidade.update({
          where: { itemId_unidadeId: { itemId, unidadeId: u.unidadeId } },
          data: { liquido: u.liquido },
          select: { unidadeId: true },
        });
      }
    }
    await this.validarVigencia(atual);
    const concluidaPor = this.ctx.usuarioId;
    const [venda] = await this.tx.venda.updateManyAndReturn({
      where: {
        ...this.escopo,
        id: vendaId,
        versao: atual.versao,
        estado: 'EM_ANDAMENTO',
      },
      data: {
        estado: 'CONCLUIDA',
        versao: { increment: 1 },
        concluidaEm,
        concluidaPor,
        comercial,
        dinheiroRecebido,
        troco,
      },
      select: cabecalho,
    });
    if (!venda)
      throw new ApplicationError('CONFLICT', 'Venda sem reserva vigente.');
    return {
      venda,
      resultado: {
        comercial,
        concluidaPor,
        concluidaEm: concluidaEm.toISOString(),
        dinheiroRecebido,
        troco,
        pagamentos: linhas,
        rateios,
      },
      efeitos: {
        aprovacaoId: comercial.aprovacaoId,
        totalLiquido: comercial.totalLiquido,
        dinheiroRecebido,
        troco,
        movimentosEstoque,
        pagamentos: linhas.map((p) => p.id),
      },
    };
  }

  async cancelar(venda: Venda) {
    await this.comercial.invalidar(venda.id, 'CANCELAMENTO');
    const liberadas = await this.reservas.liberarVenda(
      venda.id,
      venda.expiraEm,
    );
    const atualizada = await this.tx.venda.update({
      where: { id: venda.id, ...this.escopo, versao: venda.versao },
      data: { estado: 'CANCELADA', versao: { increment: 1 } },
      select: cabecalho,
    });
    return { venda: atualizada, liberadas };
  }

  async alterarItem(venda: Venda, comando: ComandoItem) {
    const vendaId = venda.id;
    const quantidade = comando.acao === 'REMOVER_ITEM' ? 0 : comando.quantidade;
    const unidadesIds =
      comando.acao === 'REMOVER_ITEM' ? undefined : comando.unidadesIds;
    let item;
    let anterior = 0;
    let material = true;
    if (comando.acao === 'INCLUIR_ITEM') {
      const { produtoId, localId } = comando;
      const produto = await this.reservas.produto(produtoId);
      if (
        !(await this.tx.localEstoque.findFirst({
          where: { ...this.escopo, id: localId, ativo: true },
          select: { id: true },
        }))
      )
        throw new ApplicationError('CONFLICT', 'Local indisponível.');
      item = await this.inserirLinha(vendaId, {
        produtoId,
        localId,
        quantidade,
        nome: produto.nome,
        controle: produto.controleEstoque,
        precoUnitario: produto.precoVenda.toFixed(2),
      });
    } else {
      item = await this.tx.itemVenda.findFirst({
        where: {
          ...this.escopo,
          id: comando.itemId,
          vendaId,
          removidoEm: null,
        },
        include: { origem: { select: { itemId: true } } },
      });
      if (!item)
        throw new ApplicationError('NOT_FOUND', 'Item não encontrado.');
      if (item.origem)
        throw new ApplicationError(
          'CONFLICT',
          'Para alterar itens do orçamento, cancele a tentativa e revise a proposta.',
        );
      anterior = item.quantidade;
      if (quantidade === anterior) {
        const reservadas = await this.tx.reservaVenda.findMany({
          where: {
            ...this.escopo,
            vendaId,
            itemId: item.id,
            estado: 'ATIVA',
            unidadeId: { not: null },
          },
          select: { unidadeId: true },
        });
        const selecao = new Set(unidadesIds);
        material =
          selecao.size !== reservadas.length ||
          reservadas.some((r) => !selecao.has(r.unidadeId!));
      }
      await this.reservas.produto(item.produtoId);
      await this.tx.itemVenda.update({
        where: { ...this.escopo, id: item.id, vendaId },
        data: quantidade
          ? { quantidade }
          : { removidoEm: await this.reservas.agora() },
      });
    }
    const expiraEm = await this.reservas.ajustar(
      { ...item, quantidade, unidadesIds },
      venda.expiraEm,
      async () => (await this.politica()).prazoReservaMinutos,
    );
    const atualizada = await this.tx.venda.update({
      where: { ...this.escopo, id: vendaId, versao: venda.versao },
      data: {
        versao: { increment: 1 },
        versaoComercial: material ? { increment: 1 } : undefined,
        expiraEm,
      },
      select: cabecalho,
    });
    const carrinho = await this.carrinho(vendaId, false);
    if (material) await this.comercial.invalidar(vendaId, 'ALTERACAO_ITEM');
    const comercial = await this.detalheComercial(atualizada, carrinho.itens);
    return {
      venda: atualizada,
      itemId: item.id,
      anterior,
      posterior: quantidade,
      resultado: { itemId: item.id, ...carrinho, comercial },
    };
  }

  async identificacaoNaConclusao(id: string) {
    const row = await this.tx.venda.findFirst({
      where: { ...this.escopo, id },
      select: { clienteNomeConclusao: true, clienteDocumentoConclusao: true },
    });
    return row?.clienteDocumentoConclusao
      ? { nome: row.clienteNomeConclusao, documento: row.clienteDocumentoConclusao }
      : null;
  }

  buscarCliente(filtro: { id: string } | { cpf: string } | { cnpj: string }) {
    return this.tx.cliente.findFirst({
      where: { empresaId: this.ctx.empresaId, ...filtro },
      select: { id: true, cpf: true, cnpj: true, nome: true, telefone: true },
    });
  }

  async vincular(venda: Venda, cliente: IdentificacaoCliente | null) {
    const cadastro = cliente ? await this.identificarCliente(cliente) : null;
    const atualizada = await this.tx.venda.update({
      where: { id: venda.id, ...this.escopo, versao: venda.versao },
      data: { clienteId: cadastro?.clienteId ?? null, versao: { increment: 1 } },
      select: cabecalho,
    });
    return { venda: atualizada, alteracao: cadastro?.alteracao ?? null };
  }

  private async identificarCliente(cliente: IdentificacaoCliente) {
    const cpf = cliente.cpf ?? null;
    const cnpj = cliente.cnpj ?? null;
    const inserido = await inserirCliente(this.tx, this.ctx.empresaId, cliente);
    let clienteId: string;
    let alteracao: AlteracaoCliente = {
      clienteCriado: false,
      nomeAlterado: false,
      telefoneAlterado: false,
    };
    if (inserido) {
      clienteId = inserido.id;
      alteracao = {
        clienteCriado: true,
        nomeAlterado: false,
        telefoneAlterado: false,
      };
    } else if (cliente.nome !== null || cliente.telefone !== null) {
      const [existente] = await this.tx.$queryRaw<
        { id: string; nome: string | null; telefone: string | null }[]
      >`
        SELECT id,nome,telefone FROM public.clientes
        WHERE empresa_id=${this.ctx.empresaId}::uuid AND (cpf=${cpf} OR cnpj=${cnpj})
        FOR NO KEY UPDATE`;
      if (!existente)
        throw new ApplicationError('CONFLICT', 'Cadastro indisponível.');
      clienteId = existente.id;
      const nomeAlterado = existente.nome === null && cliente.nome !== null;
      const telefoneAlterado =
        existente.telefone === null && cliente.telefone !== null;
      if (nomeAlterado || telefoneAlterado) {
        await this.tx.$executeRaw`
          UPDATE public.clientes
          SET nome = COALESCE(nome, ${cliente.nome}),
              telefone = COALESCE(telefone, ${cliente.telefone})
          WHERE id = ${existente.id}::uuid
            AND empresa_id = ${this.ctx.empresaId}::uuid`;
        alteracao = {
          clienteCriado: false,
          nomeAlterado,
          telefoneAlterado,
        };
      }
    } else {
      const cadastro = await this.buscarCliente(
        cliente.cpf === undefined ? { cnpj: cliente.cnpj } : { cpf: cliente.cpf },
      );
      if (!cadastro)
        throw new ApplicationError('CONFLICT', 'Cadastro indisponível.');
      clienteId = cadastro.id;
    }
    return { clienteId, alteracao };
  }

  async listar(filtro: Filtro) {
    const { inicio, fim, estado, vendedorId, vendedorNome, clienteId } = filtro;
    if (clienteId !== undefined) await this.exigirClientes();
    const espera = 'AGUARDANDO_APROVACAO_DESCONTO';
    const { efetiva } = await this.comercial.politicas();
    const agora = await this.reservas.agora();
    const pendencia = {
      estado: 'PENDENTE',
      politicaId: efetiva.id,
      versaoPolitica: efetiva.versao,
    };
    const obsoleta: Prisma.VendaWhereInput = {
      estado: espera,
      OR: [{ expiraEm: { lte: agora } }, { aprovacoes: { none: pendencia } }],
    };
    const situacao: Prisma.VendaWhereInput =
      estado === espera
        ? { estado, NOT: obsoleta }
        : estado === 'EM_ANDAMENTO'
          ? { OR: [{ estado }, obsoleta] }
          : { estado };
    const nomes = await this.nomesResponsaveis();
    const vendedores = vendedorNome ? [...nomes].filter(([, nome]) => nome.toLocaleLowerCase('pt-BR').includes(vendedorNome.toLocaleLowerCase('pt-BR'))).map(([id]) => id) : null;
    const where = {
      ...this.escopo,
      ...situacao,
      vendedorId: vendedores ? { in: vendedores, ...(vendedorId ? { equals: vendedorId } : {}) } : vendedorId,
      clienteId,
      criadaEm: { gte: inicio, lt: fim },
    };
    const contagens = await this.tx.venda.groupBy({ by: ['estado'], where, _count: { _all: true } });
    const contar = (estado: string) => contagens.find(grupo => grupo.estado === estado)?._count._all ?? 0;
    const itens = await this.tx.venda.findMany({
      where,
      select: {
        ...cabecalho,
        aprovacoes: { where: pendencia, select: { id: true } },
        cliente: this.clientesHabilitados
          ? { select: { id: true, nome: true, cpf: true, cnpj: true, telefone: true } }
          : false,
        itens: { where: { removidoEm: null }, select: { liquido: true } },
      },
      orderBy: [{ criadaEm: 'desc' }, { id: 'desc' }],
      ...paginar(filtro),
    });
    return {
      itens: itens.map(({ aprovacoes, cliente, itens: linhas, ...venda }) => ({
        ...venda,
        vendedor: { nome: nomes.get(venda.vendedorId) ?? null },
        clienteId: this.clientesHabilitados ? venda.clienteId : null,
        cliente: clientePublico(cliente ?? null),
        totalLiquido: venda.concluidaEm ? decimal(linhas.reduce((s, i) => s + centavos(i.liquido!.toFixed(2)), 0n)) : null,
        estado: venda.estado === espera &&
        (!aprovacoes.length || !venda.expiraEm || venda.expiraEm <= agora)
          ? 'EM_ANDAMENTO' as const : venda.estado,
      })),
      total: contagens.reduce((total, grupo) => total + grupo._count._all, 0),
      resumo: {
        concluidas: contar('CONCLUIDA'),
        comDevolucao: contar('DEVOLVIDA_PARCIAL') + contar('DEVOLVIDA_INTEGRAL'),
        canceladas: contar('CANCELADA'),
      },
      vendedores: (await this.tx.venda.groupBy({ by: ['vendedorId'], where: this.escopo }))
        .flatMap(({ vendedorId: id }) => {
          const nome = nomes.get(id);
          return nome ? [{ id, nome }] : [];
        }),
    };
  }

  async carrinho(vendaId: string, projetarDetalhe = true) {
    const admin = projetarDetalhe && this.ctx.perfil === 'ADMINISTRADOR';
    const rows = await this.tx.itemVenda.findMany({
      where: { ...this.escopo, vendaId, removidoEm: null },
      orderBy: [{ criadoEm: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        produtoId: true,
        localId: true,
        origem: { select: { itemId: true } },
        local: projetarDetalhe ? { select: { descricao: true } } : false,
        nomeProduto: true,
        controleEstoque: true,
        quantidade: true,
        precoUnitario: true,
        reservas: {
          select: {
            id: true,
            unidadeId: true,
            estado: true,
            quantidade: true,
            criadaEm: true,
            expiraEm: true,
            resolvidaEm: true,
            origemId: true,
          },
          orderBy: [{ criadaEm: 'asc' }, { id: 'asc' }],
        },
        custo: admin ? { select: { precoCusto: true } } : false,
      },
    });
    const vinculada = rows.some((row) => row.origem !== null);
    const itens = rows.map(({ precoUnitario, reservas, custo, local, origem, ...item }) => ({
      ...item,
      ...(vinculada ? { origem: origem ? 'ORCAMENTO' as const : 'ADICIONAL' as const } : {}),
      ...(local ? { localDescricao: local.descricao } : {}),
      ...valoresHistoricos(
        admin ? 'ADMINISTRADOR' : 'OPERACIONAL',
        precoUnitario,
        custo,
      ),
      reservas,
      unidadesIds: reservas
        .filter(
          (r) =>
            r.unidadeId && (r.estado === 'ATIVA' || r.estado === 'CONSUMIDA'),
        )
        .map((r) => r.unidadeId!)
        .sort(),
    }));
    return { itens, subtotal: subtotal(itens) };
  }

  async historico(vendaId: string, pagina: Pagina) {
    const nomes = await this.nomesResponsaveis();
    const where = { ...this.escopo, vendaId };
    const itens = await this.tx.chaveVenda.findMany({
      where,
      orderBy: { versao: 'asc' },
      select: {
        acao: true,
        versao: true,
        atorUsuarioId: true,
        ocorridoEm: true,
        resultado: true,
      },
      ...paginar(pagina),
    });
    const total = await this.tx.chaveVenda.count({ where });
    const venda = await this.tx.venda.findFirstOrThrow({
      where: { ...this.escopo, id: vendaId },
      select: { expiradaEm: true, versao: true },
    });
    const { skip, take } = paginar(pagina);
    const eventos: import('./vendas.repository.js').Evento[] = itens.map(
      ({ resultado, ...evento }) => {
        const responsavel = { ...evento, atorNome: nomes.get(evento.atorUsuarioId) ?? null };
        if (
          [
            'CANCELAR_CONCLUIDA',
            'DEVOLVER_VENDA',
            'INSPECIONAR_VENDA',
          ].includes(evento.acao)
        )
          return { ...responsavel, posVenda: resultado };
        if (evento.acao === 'CONCLUIR_VENDA')
          return { ...responsavel, conclusao: resultado };
        if (
          ![
            'SOLICITAR_APROVACAO',
            'AJUSTAR_VENDA',
            'APROVAR_AJUSTE',
            'REJEITAR_AJUSTE',
          ].includes(evento.acao)
        )
          return responsavel;
        return { ...responsavel, comercial: resultado };
      },
    );
    if (venda.expiradaEm && skip <= total && total < skip + take)
      eventos.push({
        acao: 'EXPIRAR_VENDA',
        versao: venda.versao,
        atorUsuarioId: null,
        ocorridoEm: venda.expiradaEm,
      });
    return { itens: eventos, total: total + Number(!!venda.expiradaEm) };
  }

  async nomesResponsaveis() {
    return this.posVenda.nomesResponsaveis();
  }
}

@Injectable()
export class PrismaVendasRepository extends VendasRepository {
  constructor(
    private readonly executor: AuthorizedTenantTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
    private readonly motor: EstoqueService,
  ) {
    super();
  }

  transaction<T>(
    ctx: FilialAuthorizationContext,
    modo: 'leitura' | 'escrita',
    fn: (tx: VendasTransaction) => Promise<T>,
  ) {
    const op = prismaTransactionOperation(async (tx, modulos) => {
      await modulos.exigirCapacidade('VENDAS_CAIXA');
      const clientesHabilitados = await modulos.possuiCapacidade('CLIENTES');
      return fn(new PrismaVendasTransaction(
        tx, ctx, this.audit, this.motor, modulos, clientesHabilitados,
      ));
    });
    return modo === 'leitura'
      ? this.executor.read(ctx, op, {
          consistentSnapshot: true,
          sqlReadOnly: true,
        })
      : this.executor.write(ctx, op);
  }
}
