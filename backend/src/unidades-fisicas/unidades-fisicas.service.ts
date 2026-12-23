import { filtroVenda } from '../estoque/disponibilidade-venda.js';
import { Injectable } from '@nestjs/common';
import type {
  FilialAuthorizationContext,
  TenantAuthorizationContext,
} from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';
import { Imei } from './imei.js';
import {
  UnidadesFisicasRepository,
  type UnidadesFisicasTransaction,
} from './unidades-fisicas.repository.js';

function objeto(input: unknown, campos: string[]): Record<string, unknown> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((campo) => !campos.includes(campo))
  )
    throw new ApplicationError('VALIDATION', 'Campos inválidos.');
  return input as Record<string, unknown>;
}

function uuid(input: unknown): string {
  if (typeof input !== 'string' || !isValidUuid(input))
    throw new ApplicationError('VALIDATION', 'Identificador inválido.');
  return input;
}

function pagina(input: unknown, padrao: number, maximo: number): number {
  if (input === undefined) return padrao;
  if (
    typeof input !== 'string' ||
    !/^[1-9][0-9]*$/.test(input) ||
    !Number.isSafeInteger(Number(input)) ||
    Number(input) > maximo
  )
    throw new ApplicationError('VALIDATION', 'Paginação inválida.');
  return Number(input);
}

function escrita(
  context: TenantAuthorizationContext,
): asserts context is FilialAuthorizationContext {
  if (
    context.scope !== 'FILIAL' ||
    context.access !== 'READ_WRITE' ||
    !['ADMINISTRADOR', 'OPERACIONAL'].includes(context.perfil)
  )
    throw new ApplicationError(
      'AUTHORIZATION',
      'Escrita exige filial autorizada.',
    );
}

@Injectable()
export class UnidadesFisicasService {
  constructor(private readonly unidades: UnidadesFisicasRepository) {}

  criar(context: TenantAuthorizationContext, input: unknown) {
    escrita(context);
    return this.unidades.transaction(context, (tx) =>
      this.registrarNaTransacao(tx, context, input),
    );
  }

  /** Reutilizável pela integração #55: participante e auditoria na transação do chamador. */
  async registrarNaTransacao(
    tx: UnidadesFisicasTransaction,
    context: TenantAuthorizationContext,
    input: unknown,
  ) {
    escrita(context);
    const body = objeto(input, ['produtoId', 'imeis']);
    const produtoId = uuid(body.produtoId);
    const valores = body.imeis === undefined ? [] : body.imeis;
    if (!Array.isArray(valores))
      throw new ApplicationError('VALIDATION', 'Lista de IMEIs inválida.');
    const imeis = valores.map((valor: unknown) => Imei.criar(valor).valor);
    if (new Set(imeis).size !== imeis.length)
      throw new ApplicationError(
        'VALIDATION',
        'IMEIs repetidos na mesma unidade.',
      );
    await tx.validarProduto(produtoId);
    const unidade = await tx.criar(produtoId, imeis);
    await tx.auditoria.append({
      ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
      acao: 'CRIAR_UNIDADE_FISICA',
      entidade: 'UNIDADE_FISICA',
      entidadeId: unidade.id,
      resultado: 'SUCESSO',
      escopo: 'OPERACIONAL',
      empresaId: context.empresaId,
      filialId: context.filialId,
      antes: null,
      depois: {
        produtoId: unidade.produtoId,
        quantidadeImeis: unidade.imeis.length,
      },
    });
    return unidade;
  }

  consultar(context: TenantAuthorizationContext, id: unknown) {
    const unidadeId = uuid(id);
    return this.unidades.transaction(context, (tx) => tx.consultar(unidadeId));
  }

  listar(context: TenantAuthorizationContext, input: unknown) {
    const query = objeto(input, ['produtoId', 'pagina', 'limite', 'paraVenda']);
    const paraVenda = filtroVenda(query.paraVenda);
    const busca = {
      paraVenda,
      ...(query.produtoId === undefined
        ? {}
        : { produtoId: uuid(query.produtoId) }),
      pagina: pagina(query.pagina, 1, 100000),
      limite: pagina(query.limite, 20, 100),
    };
    return this.unidades.transaction(context, (tx) => tx.listar(busca), busca.paraVenda);
  }

  buscarPorImei(context: TenantAuthorizationContext, input: unknown) {
    const body = objeto(input, ['imei', 'produtoId', 'pagina', 'limite']);
    const busca = {
      paraVenda: true,
      imei: Imei.criar(body.imei).valor,
      ...(body.produtoId === undefined ? {} : { produtoId: uuid(body.produtoId) }),
      pagina: pagina(body.pagina, 1, 100000),
      limite: pagina(body.limite, 20, 100),
    };
    return this.unidades.transaction(context, (tx) => tx.listar(busca), true);
  }
}
