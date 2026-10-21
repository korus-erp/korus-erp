import { Injectable } from '@nestjs/common';
import type {
  TenantAuthorizationContext,
  FilialAuthorizationContext,
} from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { isValidUuid } from '../database/transaction-executors.js';
import {
  CategoriasRepository,
  type BuscaCategorias,
} from './categorias.repository.js';

function objeto(value: unknown, campos: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !campos.includes(key))
  )
    throw new ApplicationError('VALIDATION', 'Campos inválidos.');
  return value as Record<string, unknown>;
}
function texto(value: unknown): string {
  if (typeof value !== 'string' || !value.trim())
    throw new ApplicationError('VALIDATION', 'Nome ou busca inválidos.');
  return value.trim();
}
function idValido(id: string) {
  if (typeof id !== 'string' || !isValidUuid(id))
    throw new ApplicationError('VALIDATION', 'Identificador inválido.');
}
function escrita(
  context: TenantAuthorizationContext,
): asserts context is FilialAuthorizationContext {
  if (
    context.scope !== 'FILIAL' ||
    context.access !== 'READ_WRITE' ||
    context.perfil !== 'ADMINISTRADOR'
  )
    throw new ApplicationError(
      'AUTHORIZATION',
      'Somente administrador em filial ativa pode alterar categorias.',
    );
}
function inteiro(value: unknown, padrao: number, maximo: number) {
  if (value === undefined) return padrao;
  if (
    typeof value !== 'string' ||
    !/^[1-9]\d*$/.test(value) ||
    !Number.isSafeInteger(Number(value)) ||
    Number(value) > maximo
  )
    throw new ApplicationError('VALIDATION', 'Paginação inválida.');
  return Number(value);
}

@Injectable()
export class CategoriasService {
  constructor(private readonly categorias: CategoriasRepository) {}

  listar(context: TenantAuthorizationContext, input: unknown) {
    const query = objeto(input, ['busca', 'pagina', 'limite']);
    const busca: BuscaCategorias = {
      pagina: inteiro(query.pagina, 1, 100000),
      limite: inteiro(query.limite, 20, 100),
    };
    if (query.busca !== undefined) busca.busca = texto(query.busca);
    return this.categorias.transaction(context, (tx) => tx.listar(busca));
  }

  consultar(context: TenantAuthorizationContext, id: string) {
    idValido(id);
    return this.categorias.transaction(context, (tx) => tx.consultar(id));
  }

  criar(context: TenantAuthorizationContext, input: unknown) {
    escrita(context);
    const nome = texto(objeto(input, ['nome']).nome);
    return this.categorias.transaction(context, async (tx) => {
      const categoria = await tx.criar(nome);
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'CRIAR_CATEGORIA',
        entidade: 'CATEGORIA',
        entidadeId: categoria.id,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: null,
        antes: null,
        depois: { nome: categoria.nome },
      });
      return categoria;
    });
  }

  editar(context: TenantAuthorizationContext, id: string, input: unknown) {
    escrita(context);
    idValido(id);
    const nome = texto(objeto(input, ['nome']).nome);
    return this.categorias.transaction(context, async (tx) => {
      const antes = await tx.consultar(id, true);
      const categoria = await tx.editar(id, nome);
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: 'EDITAR_CATEGORIA',
        entidade: 'CATEGORIA',
        entidadeId: id,
        resultado: 'SUCESSO',
        escopo: 'OPERACIONAL',
        empresaId: context.empresaId,
        filialId: null,
        antes: { nome: antes.nome },
        depois: { nome: categoria.nome },
      });
      return categoria;
    });
  }
}
