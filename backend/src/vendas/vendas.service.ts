import { Injectable } from '@nestjs/common';
import type { FilialAuthorizationContext } from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  buscaCpf,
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
      let alteracao: AlteracaoCliente | null = null;
      if (comando.acao === 'INICIAR_VENDA') {
        await tx.caixa.bloquearCaixaAberto(comando.caixaId);
        venda = await tx.criar(comando.caixaId);
      } else {
        const atual = await tx.consultar(comando.vendaId, true);
        autorizarEdicao(ctx, atual);
        if (
          atual.estado !== 'EM_ANDAMENTO' ||
          atual.versao !== comando.versaoEsperada
        )
          throw new ApplicationError(
            'CONFLICT',
            'Estado ou versão incompatível.',
          );
        antes = { versao: atual.versao, clienteId: atual.clienteId };
        const vinculo = await tx.vincular(atual, comando.cliente);
        venda = vinculo.venda;
        alteracao = vinculo.alteracao;
      }
      const registro: Registro = {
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
        itens: await tx.itens(vendaId),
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
