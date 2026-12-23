import { formatarDocumentoCliente, mascararDocumentoCliente } from '../clientes/cliente-dados.js';
import { Injectable } from '@nestjs/common';
import type { FilialAuthorizationContext } from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  buscaDocumento,
  cancelarVenda,
  concluirVenda,
  configurarPolitica,
  ajustar,
  solicitar,
  decidir,
  filtroFila,
  editarItem,
  removerItem,
  clientePublico,
  filtroVendas,
  hashComando,
  iniciarVenda,
  paginaHistorico,
  posVenda,
  type PosVenda,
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

function resultado(
  venda: Venda,
  registro: Registro,
  repetida: boolean,
  clientesHabilitados: boolean,
) {
  return {
    venda: {
      id: venda.id,
      vendedorId: venda.vendedorId,
      caixaId: venda.caixaId,
      estado: registro.estado,
      versao: registro.versao,
      clienteId: clientesHabilitados ? registro.clienteId : null,
      expiraEm: registro.expiraEm,
      criadaEm: venda.criadaEm,
    },
    ...(registro.resultado
      ? ['CANCELAR_CONCLUIDA', 'DEVOLVER_VENDA', 'INSPECIONAR_VENDA'].includes(
          registro.acao,
        )
        ? { posVenda: registro.resultado }
        : { carrinho: registro.resultado }
      : {}),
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
  concluir(ctx: FilialAuthorizationContext, id: string, input: unknown) {
    return this.executar(ctx, concluirVenda(id, input));
  }
  cancelar(ctx: FilialAuthorizationContext, id: string, input: unknown) {
    if (
      input &&
      typeof input === 'object' &&
      ('caixaId' in input || 'destinacoes' in input || 'estornos' in input)
    ) {
      this.exigirAdmin(ctx);
      return this.executarPos(ctx, posVenda(id, input, 'CANCELAR_CONCLUIDA'));
    }
    return this.executar(ctx, cancelarVenda(id, input));
  }

  devolver(ctx: FilialAuthorizationContext, id: string, input: unknown) {
    this.exigirAdmin(ctx);
    return this.executarPos(ctx, posVenda(id, input, 'DEVOLVER_VENDA'));
  }

  inspecionar(
    ctx: FilialAuthorizationContext,
    id: string,
    input: unknown,
    origemId?: string,
  ) {
    this.exigirAdmin(ctx);
    return this.executarPos(
      ctx,
      posVenda(id, input, 'INSPECIONAR_VENDA', origemId),
    );
  }

  devolucoes(ctx: FilialAuthorizationContext, id: string, input: unknown) {
    const vendaId = uuid(id),
      pagina = paginaHistorico(input);
    return this.repo.transaction(ctx, 'leitura', async (tx) => {
      await tx.consultar(vendaId);
      return { ...(await tx.posVenda.operacoes(vendaId, pagina)), ...pagina };
    });
  }

  private executarPos(ctx: FilialAuthorizationContext, comando: PosVenda) {
    const hashConteudo = hashComando(comando);
    return this.repo.transaction(ctx, 'escrita', async (tx) => {
      const anterior = await tx.buscarChave(comando.chaveIdempotencia);
      if (anterior) {
        if (
          anterior.atorUsuarioId !== ctx.usuarioId ||
          anterior.hashConteudo !== hashConteudo
        )
          throw new ApplicationError('CONFLICT', 'Chave incompatível.');
        return resultado(await tx.consultar(anterior.vendaId), anterior, true, tx.clientesHabilitados);
      }
      const antes = await tx.consultar(comando.vendaId, true);
      const { venda, resultado: snapshot, inspecoesAuditadas } = await tx.posVenda.executar(
        antes,
        comando,
        hashConteudo,
      );
      const registro = {
        acao: comando.acao,
        hashConteudo,
        atorUsuarioId: ctx.usuarioId,
        vendaId: venda.id,
        estado: venda.estado,
        versao: venda.versao,
        clienteId: venda.clienteId,
        expiraEm: venda.expiraEm,
        resultado: snapshot,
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
        antes: { versao: antes.versao, estado: antes.estado },
        depois: {
          versao: venda.versao,
          estado: venda.estado,
          operacaoId: snapshot.operacaoId,
          origemId: snapshot.origemId,
          caixaId: snapshot.caixaId,
          total: snapshot.total,
          itens: snapshot.itens,
          inspecoes: inspecoesAuditadas,
        },
      });
      return resultado(venda, registro, false, tx.clientesHabilitados);
    });
  }
  politica(ctx: FilialAuthorizationContext) {
    this.exigirAdmin(ctx);
    return this.repo.transaction(ctx, 'leitura', (tx) => tx.politica());
  }
  configurar(ctx: FilialAuthorizationContext, input: unknown) {
    this.exigirAdmin(ctx);
    const comando = configurarPolitica(input);
    return this.repo.transaction(ctx, 'escrita', (tx) =>
      tx.configurar(
        comando,
        hashComando({ ...comando, filialId: ctx.filialId }),
      ),
    );
  }
  ajustar(ctx: FilialAuthorizationContext, id: string, input: unknown) {
    return this.executar(ctx, ajustar(id, input));
  }
  solicitar(ctx: FilialAuthorizationContext, id: string, input: unknown) {
    return this.executar(ctx, solicitar(id, input));
  }
  decidir(
    ctx: FilialAuthorizationContext,
    id: string,
    aprovacaoId: string,
    input: unknown,
  ) {
    this.exigirAdmin(ctx);
    return this.executar(ctx, decidir(id, aprovacaoId, input));
  }
  fila(ctx: FilialAuthorizationContext, input: unknown) {
    this.exigirAdmin(ctx);
    const filtro = filtroFila(input);
    return this.repo.transaction(ctx, 'leitura', async (tx) => ({
      ...(await tx.fila(filtro)),
      pagina: filtro.pagina,
      limite: filtro.limite,
    }));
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
        if (comando.acao === 'VINCULAR_CLIENTE' && comando.cliente) {
          await tx.exigirClientes();
        }
        return resultado(venda, anterior, true, tx.clientesHabilitados);
      }

      let venda: Venda;
      let antes = null;
      let alteracao:
        | Awaited<ReturnType<typeof tx.concluir>>['efeitos']
        | AlteracaoCliente
        | {
            aprovacaoId: string | null;
            versaoComercial: number;
            autoaprovacao: boolean;
            totalLiquido: string;
            tipo: string | null;
            modalidade: string | null;
            valor: string | null;
          }
        | { liberadas: number }
        | { itemId: string; quantidade: number }
        | null = null;
      let snapshot: unknown;
      if (comando.acao === 'INICIAR_VENDA') {
        await tx.caixa.bloquearCaixaAberto(comando.caixaId);
        venda = await tx.criar(comando.caixaId);
      } else {
        const original = await tx.consultar(comando.vendaId, true);
        autorizarEdicao(ctx, original);
        if (comando.acao === 'VINCULAR_CLIENTE' && comando.cliente) {
          await tx.exigirClientes();
        }
        const atual =
          comando.acao === 'CONCLUIR_VENDA'
            ? original
            : await tx.prepararEdicao(original, comando);
        if (
          (atual.estado !== 'EM_ANDAMENTO' &&
            !(
              [
                'CANCELAR_VENDA',
                'AJUSTAR_VENDA',
                'APROVAR_AJUSTE',
                'REJEITAR_AJUSTE',
              ].includes(comando.acao) &&
              atual.estado === 'AGUARDANDO_APROVACAO_DESCONTO'
            )) ||
          atual.versao !== comando.versaoEsperada
        )
          throw new ApplicationError(
            'CONFLICT',
            'Estado ou versão incompatível.',
          );
        antes = {
          versao: atual.versao,
          clienteId: atual.clienteId,
          estado: atual.estado,
        };
        if (comando.acao === 'CONCLUIR_VENDA') {
          const conclusao = await tx.concluir(atual, comando, hashConteudo);
          venda = conclusao.venda;
          snapshot = conclusao.resultado;
          alteracao = conclusao.efeitos;
        } else if (comando.acao === 'VINCULAR_CLIENTE') {
          const vinculo = await tx.vincular(atual, comando.cliente);
          venda = vinculo.venda;
          alteracao = vinculo.alteracao;
        } else if (comando.acao === 'CANCELAR_VENDA') {
          const cancelamento = await tx.cancelar(atual);
          venda = cancelamento.venda;
          alteracao = { liberadas: cancelamento.liberadas };
        } else if (
          comando.acao === 'AJUSTAR_VENDA' ||
          comando.acao === 'SOLICITAR_APROVACAO' ||
          'aprovacaoId' in comando
        ) {
          const operacao = await tx.executarComercial(atual, comando);
          venda = operacao.venda;
          const { aprovacaoId, versaoComercial, totalLiquido, ajuste } =
            operacao.resultado;
          alteracao = {
            aprovacaoId:
              'aprovacaoId' in comando ? comando.aprovacaoId : aprovacaoId,
            versaoComercial,
            autoaprovacao: operacao.autoaprovacao,
            totalLiquido,
            tipo: ajuste?.tipo ?? null,
            modalidade: ajuste?.modalidade ?? null,
            valor: ajuste?.valor ?? null,
          };
          snapshot = {
            ...operacao.resultado,
            aprovacaoId: alteracao.aprovacaoId,
            autoaprovacao: operacao.autoaprovacao,
          };
        } else {
          const item = await tx.alterarItem(atual, comando);
          venda = item.venda;
          snapshot = item.resultado;
          antes = { ...antes, itemId: item.itemId, quantidade: item.anterior };
          alteracao = { itemId: item.itemId, quantidade: item.posterior };
        }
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
      await tx.validarVigencia(venda);
      return resultado(venda, registro, false, tx.clientesHabilitados);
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

  comprovante(ctx: FilialAuthorizationContext, id: string) {
    return this.consultar(ctx, id, true);
  }

  consultar(ctx: FilialAuthorizationContext, id: string, paraComprovante = false) {
    const vendaId = uuid(id);
    return this.repo.transaction(ctx, 'leitura', async (tx) => {
      const venda = await tx.consultar(vendaId);
      if (paraComprovante && !venda.concluidaEm)
        throw new ApplicationError('CONFLICT', 'Venda ainda não concluída.');
      const fotografia = paraComprovante ? await tx.identificacaoNaConclusao(vendaId) : null;
      const cliente = !fotografia && tx.clientesHabilitados && venda.clienteId
        ? await tx.buscarCliente({ id: venda.clienteId })
        : null;
      const cadastro = clientePublico(cliente);
      const documentoAtual = cadastro && ('cpf' in cadastro ? cadastro.cpf : cadastro.cnpj);
      const identificacaoComprovante = fotografia ? {
        nome: fotografia.nome,
        documento: tx.clientesHabilitados ? formatarDocumentoCliente(fotografia.documento)
          : mascararDocumentoCliente(fotografia.documento),
        origem: 'CONCLUSAO',
      } : documentoAtual ? { nome: cadastro?.nome ?? null, documento: documentoAtual, origem: 'CADASTRO_ATUAL' } : null;
      const carrinho = await tx.carrinho(vendaId);
      const comercial = await tx.detalheComercial(venda, carrinho.itens);
      const nomes = await tx.nomesResponsaveis();
      return {
        ...venda,
        vendedor: { nome: nomes.get(venda.vendedorId) ?? null },
        estado:
          venda.estado === 'AGUARDANDO_APROVACAO_DESCONTO' &&
          comercial.estadoAprovacao === 'INVALIDADA'
            ? 'EM_ANDAMENTO'
            : venda.estado,
        clienteId: !paraComprovante && tx.clientesHabilitados ? venda.clienteId : null,
        cliente: paraComprovante ? null : cadastro,
        ...(paraComprovante ? { identificacaoComprovante } : {}),
        ...carrinho,
        ...(venda.concluidaEm ? await tx.posVenda.detalhe(vendaId) : {}),
        comercial,
      };
    });
  }

  buscar(ctx: FilialAuthorizationContext, body: unknown) {
    const documento = buscaDocumento(body);
    return this.repo.transaction(ctx, 'leitura', async (tx) => {
      await tx.exigirClientes();
      return { cliente: clientePublico(await tx.buscarCliente(documento)) };
    });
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
