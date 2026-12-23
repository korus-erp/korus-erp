import { filtroVenda } from '../estoque/disponibilidade-venda.js';
import { Injectable } from '@nestjs/common';
import { minimizeAuditText } from '../audit/audit-text.js';
import { validarSelecaoUnidades } from '../estoque/composicao-unidades.js';
import type { AuditValue } from '../audit/audit.repository.js';
import type {
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import {
  cadastroLocal,
  hashTransferencia,
  objeto,
  pagina,
  texto,
  transferenciaLocal,
  uuid,
} from './local.js';
import {
  LocaisRepository,
  type BuscaLocalEstoque,
  type LocaisTransaction,
  type MovimentoLocal,
} from './locais.repository.js';

function escrita(
  context: TenantAuthorizationContext,
  administrador = false,
): asserts context is FilialAuthorizationContext {
  if (
    context.scope !== 'FILIAL' ||
    context.access !== 'READ_WRITE' ||
    !['ADMINISTRADOR', 'OPERACIONAL'].includes(context.perfil) ||
    (administrador && context.perfil !== 'ADMINISTRADOR')
  )
    throw new ApplicationError('AUTHORIZATION', 'Operação não autorizada.');
}
function buscaEstoque(input: unknown, saldos = false): BuscaLocalEstoque {
  const body = objeto(input, [
    'produtoId',
    'localId',
    'pagina',
    'limite',
    ...(saldos ? ['paraVenda'] : []),
  ]);
  return {
    paraVenda: filtroVenda(body.paraVenda),
    produtoId: body.produtoId === undefined ? undefined : uuid(body.produtoId),
    localId: body.localId === undefined ? undefined : uuid(body.localId),
    pagina: pagina(body.pagina, 100000, 1),
    limite: pagina(body.limite, 100, 20),
  };
}
function publico(movimento: MovimentoLocal) {
  const { hashConteudo: _hash, ...resultado } = movimento;
  return resultado;
}
@Injectable()
export class LocaisService {
  constructor(private readonly locais: LocaisRepository) {}
  listar(context: TenantAuthorizationContext, input: unknown) {
    const body = objeto(input, ['busca', 'ativo', 'pagina', 'limite']);
    if (
      body.ativo !== undefined &&
      body.ativo !== 'true' &&
      body.ativo !== 'false'
    )
      throw new ApplicationError('VALIDATION', 'Estado inválido.');
    return this.locais.transaction(context, (tx) =>
      tx.listar({
        busca: body.busca === undefined ? undefined : texto(body.busca, 120),
        ativo: body.ativo === undefined ? undefined : body.ativo === 'true',
        pagina: pagina(body.pagina, 100000, 1),
        limite: pagina(body.limite, 100, 20),
      }),
    );
  }
  criar(context: TenantAuthorizationContext, input: unknown) {
    escrita(context, true);
    const dados = cadastroLocal(input);
    return this.locais.transaction(context, async (tx) => {
      const local = await tx.criar(dados);
      if (!local)
        throw new ApplicationError('CONFLICT', 'Código já utilizado.');
      await this.auditar(tx, context, 'CRIAR_LOCAL', local.id, null, local);
      return local;
    });
  }
  editar(context: TenantAuthorizationContext, id: string, input: unknown) {
    escrita(context, true);
    id = uuid(id);
    const body = objeto(input, ['descricao', 'ativo']);
    if (
      !Object.keys(body).length ||
      (body.ativo !== undefined && typeof body.ativo !== 'boolean')
    )
      throw new ApplicationError('VALIDATION', 'Alteração inválida.');
    const dados = {
      descricao:
        body.descricao === undefined ? undefined : texto(body.descricao, 120),
      ativo: body.ativo as boolean | undefined,
    };
    return this.locais.transaction(context, async (tx) => {
      await tx.bloquearCatalogo();
      const antes = await tx.bloquearLocal(id);
      if (antes.protegido)
        throw new ApplicationError('CONFLICT', 'Local protegido.');
      if (dados.ativo === false && (await tx.temSaldo(id)))
        throw new ApplicationError('CONFLICT', 'Local possui saldo.');
      const depois = await tx.editar(id, dados);
      await this.auditar(tx, context, 'ALTERAR_LOCAL', id, antes, depois);
      return depois;
    });
  }
  listarSaldos(context: TenantAuthorizationContext, input: unknown) {
    const busca = buscaEstoque(input, true);
    return this.locais.transaction(context, (tx) => tx.listarSaldos(busca), busca.paraVenda);
  }
  listarMovimentos(context: TenantAuthorizationContext, input: unknown) {
    const busca = buscaEstoque(input);
    return this.locais.transaction(context, async (tx) => {
      const result = await tx.listarMovimentos(busca);
      return {
        ...result,
        itens: result.itens.map((movimento) => ({
          ...publico(movimento),
          justificativa: movimento.justificativa === null ? null : minimizeAuditText(movimento.justificativa),
          observacao: movimento.observacao === null ? null : minimizeAuditText(movimento.observacao),
        })),
      };
    });
  }
  movimentar(context: TenantAuthorizationContext, input: unknown) {
    escrita(context);
    const comando = transferenciaLocal(input);
    const hash = hashTransferencia(context.filialId, comando);
    return this.locais.transaction(context, async (tx) => {
      await tx.bloquearChave(comando.chaveIdempotencia);
      const existente = await tx.buscarRepeticao(comando.chaveIdempotencia);
      if (existente) {
        if (
          existente.hashConteudo !== hash ||
          existente.atorUsuarioId !== context.usuarioId
        )
          throw new ApplicationError('CONFLICT', 'Chave já utilizada.');
        return { movimento: publico(existente), repetido: true };
      }
      await tx.validarProduto(comando.produtoId);
      validarSelecaoUnidades(
        await tx.unidades.consultarBase(comando.produtoId),
        comando.unidadesIds,
        comando.quantidade,
        { classificacao: 'PROPRIO_LOJA', localId: comando.origemLocalId },
      );
      for (const id of [comando.origemLocalId, comando.destinoLocalId].sort()) {
        if (!(await tx.bloquearLocal(id)).ativo)
          throw new ApplicationError('CONFLICT', 'Local inativo.');
      }
      if (comando.movimentoOriginalId)
        await tx.validarCorrecao(
          comando.movimentoOriginalId,
          comando.produtoId,
        );
      // Produto e locais já bloqueados; a mesma ordem vale para movimentos opostos.
      const origemAnterior = await tx.saldoParaAtualizacao(
        comando.produtoId,
        comando.origemLocalId,
      );
      const destinoAnterior = await tx.saldoParaAtualizacao(
        comando.produtoId,
        comando.destinoLocalId,
      );
      const origemPosterior = origemAnterior - comando.quantidade;
      const destinoPosterior = destinoAnterior + comando.quantidade;
      if (origemPosterior < 0 || destinoPosterior > 2147483647)
        throw new ApplicationError(
          'CONFLICT',
          'Saldo insuficiente ou limite excedido.',
        );
      await tx.atualizarSaldo(
        comando.produtoId,
        comando.origemLocalId,
        origemPosterior,
      );
      await tx.atualizarSaldo(
        comando.produtoId,
        comando.destinoLocalId,
        destinoPosterior,
      );
      const movimento = await tx.registrar(comando, hash, {
        origemAnterior,
        origemPosterior,
        destinoAnterior,
        destinoPosterior,
      });
      if (comando.unidadesIds)
        await tx.unidades.posicionar(
          comando.produtoId,
          comando.unidadesIds,
          'PROPRIO_LOJA',
          comando.destinoLocalId,
        );
      await this.auditar(
        tx,
        context,
        'MOVIMENTAR_ENTRE_LOCAIS',
        movimento.id,
        { origem: origemAnterior, destino: destinoAnterior },
        {
          produtoId: comando.produtoId,
          unidadesIds: comando.unidadesIds ?? [],
          origemLocalId: comando.origemLocalId,
          destinoLocalId: comando.destinoLocalId,
          quantidade: comando.quantidade,
          origem: origemPosterior,
          destino: destinoPosterior,
          movimentoOriginalId: comando.movimentoOriginalId,
          justificativa: comando.justificativa,
        },
      );
      return { movimento: publico(movimento), repetido: false };
    });
  }
  private auditar(
    tx: LocaisTransaction,
    context: FilialAuthorizationContext,
    acao: string,
    id: string,
    antes: AuditValue,
    depois: AuditValue,
  ) {
    return tx.auditoria.append({
      ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
      acao,
      entidade:
        acao === 'MOVIMENTAR_ENTRE_LOCAIS'
          ? 'MOVIMENTO_LOCAL'
          : 'LOCAL_ESTOQUE',
      entidadeId: id,
      resultado: 'SUCESSO',
      escopo: 'OPERACIONAL',
      empresaId: context.empresaId,
      filialId: context.filialId,
      antes,
      depois,
    });
  }
}
