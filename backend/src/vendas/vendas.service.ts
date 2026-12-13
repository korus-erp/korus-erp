import { Injectable } from '@nestjs/common';
import type { FilialAuthorizationContext } from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  buscaCpf,
  cancelarVenda,
  configurarPrazo,
  editarItem,
  removerItem,
  clientePublico,
  filtroVendas,
  hashComando,
  iniciarVenda,
  paginaHistorico,
  uuid,
  vincularCliente,
  type Comando,
} from './venda.js';
import {
  VendasRepository,
  type AlteracaoCliente,
  type Venda,
  type Registro,
} from './vendas.repository.js';

function autorizarEdicao(ctx: FilialAuthorizationContext, venda: Venda) {
  if (ctx.perfil !== 'ADMINISTRADOR' && venda.vendedorId !== ctx.usuarioId)
    throw new ApplicationError('AUTHORIZATION', 'Carrinho de outro vendedor.');
}

function resultado(venda: Venda, registro: Registro, repetida: boolean) {
  return {
    venda: {
      id: venda.id,
      vendedorId: venda.vendedorId,
      caixaId: venda.caixaId,
      estado: registro.estado,
      versao: registro.versao,
      clienteId: registro.clienteId,
      expiraEm: registro.expiraEm,
      criadaEm: venda.criadaEm,
    },
    ...(registro.resultado ? { carrinho: registro.resultado } : {}),
    repetida,
  };
}

@Injectable()
export class VendasService {
  constructor(private readonly repo: VendasRepository) {}

  iniciar(ctx: FilialAuthorizationContext, body: unknown) {
    return this.executar(ctx, iniciarVenda(body));
  }

  vincular(ctx: FilialAuthorizationContext, id: string, body: unknown) {
    return this.executar(ctx, vincularCliente(id, body));
  }

  editar(
    ctx: FilialAuthorizationContext,
    id: string,
    input: unknown,
    itemId?: string,
  ) {
    return this.executar(ctx, editarItem(id, input, itemId));
  }
  remover(
    ctx: FilialAuthorizationContext,
    id: string,
    itemId: string,
    chave: string,
    versao: string,
  ) {
    return this.executar(ctx, removerItem(id, itemId, chave, versao));
  }
  cancelar(ctx: FilialAuthorizationContext, id: string, input: unknown) {
    return this.executar(ctx, cancelarVenda(id, input));
  }
  politica(ctx: FilialAuthorizationContext) {
    this.exigirAdmin(ctx);
    return this.repo.transaction(ctx, 'leitura', (tx) => tx.politica());
  }
  configurar(ctx: FilialAuthorizationContext, input: unknown) {
    this.exigirAdmin(ctx);
    const comando = configurarPrazo(input);
    return this.repo.transaction(ctx, 'escrita', (tx) =>
      tx.configurar(
        comando,
        hashComando({ ...comando, filialId: ctx.filialId }),
      ),
    );
  }
  private exigirAdmin(ctx: FilialAuthorizationContext) {
    if (ctx.perfil !== 'ADMINISTRADOR')
      throw new ApplicationError(
        'AUTHORIZATION',
        'Configuração restrita ao administrador.',
      );
  }

  private executar(ctx: FilialAuthorizationContext, comando: Comando) {
    const hashConteudo = hashComando(comando);
    return this.repo.transaction(ctx, 'escrita', async (tx) => {
      const anterior = await tx.buscarChave(comando.chaveIdempotencia);
      if (anterior) {
        if (
          anterior.atorUsuarioId !== ctx.usuarioId ||
          anterior.hashConteudo !== hashConteudo
        )
          throw new ApplicationError('CONFLICT', 'Chave incompatível.');
        const venda = await tx.consultar(anterior.vendaId);
        autorizarEdicao(ctx, venda);
        return resultado(venda, anterior, true);
      }

      let venda: Venda;
      let antes = null;
      let alteracao:
        | AlteracaoCliente
        | { liberadas: number }
        | { itemId: string; quantidade: number }
        | null = null;
      let snapshot: unknown;
      if (comando.acao === 'INICIAR_VENDA') {
        await tx.caixa.bloquearCaixaAberto(comando.caixaId);
        venda = await tx.criar(comando.caixaId);
      } else {
        const atual = await tx.consultar(comando.vendaId, true);
        autorizarEdicao(ctx, atual);
        if (
          (atual.estado !== 'EM_ANDAMENTO' &&
            !(
              comando.acao === 'CANCELAR_VENDA' &&
              atual.estado === 'AGUARDANDO_APROVACAO_DESCONTO'
            )) ||
          atual.versao !== comando.versaoEsperada
        )
          throw new ApplicationError(
            'CONFLICT',
            'Estado ou versão incompatível.',
          );
        await tx.validarVigencia(atual);
        antes = {
          versao: atual.versao,
          clienteId: atual.clienteId,
          estado: atual.estado,
        };
        if (comando.acao === 'VINCULAR_CLIENTE') {
          const vinculo = await tx.vincular(atual, comando.cliente);
          venda = vinculo.venda;
          alteracao = vinculo.alteracao;
        } else if (comando.acao === 'CANCELAR_VENDA') {
          const cancelamento = await tx.cancelar(atual);
          venda = cancelamento.venda;
          alteracao = { liberadas: cancelamento.liberadas };
        } else {
          const item = await tx.alterarItem(atual, comando);
          venda = item.venda;
          snapshot = item.resultado;
          antes = { ...antes, itemId: item.itemId, quantidade: item.anterior };
          alteracao = { itemId: item.itemId, quantidade: item.posterior };
        }
        await tx.validarVigencia(venda);
      }
      const registro: Registro = {
        resultado: snapshot,
        acao: comando.acao,
        hashConteudo,
        atorUsuarioId: ctx.usuarioId,
        vendaId: venda.id,
        estado: venda.estado,
        versao: venda.versao,
        clienteId: venda.clienteId,
        expiraEm: venda.expiraEm,
      };
      await tx.registrar(comando, registro);
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: ctx.usuarioId },
        acao: comando.acao,
        entidade: 'VENDA',
        entidadeId: venda.id,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: ctx.empresaId,
        filialId: ctx.filialId,
        antes,
        depois: {
          versao: venda.versao,
          estado: venda.estado,
          caixaId: venda.caixaId,
          vendedorId: venda.vendedorId,
          clienteId: venda.clienteId,
          ...alteracao,
        },
      });
      return resultado(venda, registro, false);
    });
  }

  listar(ctx: FilialAuthorizationContext, query: unknown) {
    const filtro = filtroVendas(query);
    return this.repo.transaction(ctx, 'leitura', async (tx) => ({
      ...(await tx.listar(filtro)),
      pagina: filtro.pagina,
      limite: filtro.limite,
    }));
  }

  consultar(ctx: FilialAuthorizationContext, id: string) {
    const vendaId = uuid(id);
    return this.repo.transaction(ctx, 'leitura', async (tx) => {
      const venda = await tx.consultar(vendaId);
      const cliente = venda.clienteId
        ? await tx.buscarCliente({ id: venda.clienteId })
        : null;
      return {
        ...venda,
        cliente: clientePublico(cliente),
        ...(await tx.carrinho(vendaId)),
      };
    });
  }

  buscar(ctx: FilialAuthorizationContext, body: unknown) {
    const cpf = buscaCpf(body);
    return this.repo.transaction(ctx, 'leitura', async (tx) => ({
      cliente: clientePublico(await tx.buscarCliente({ cpf })),
    }));
  }

  historico(ctx: FilialAuthorizationContext, id: string, query: unknown) {
    const vendaId = uuid(id);
    const pagina = paginaHistorico(query);
    return this.repo.transaction(ctx, 'leitura', async (tx) => {
      await tx.consultar(vendaId);
      return { ...(await tx.historico(vendaId, pagina)), ...pagina };
    });
  }
}
