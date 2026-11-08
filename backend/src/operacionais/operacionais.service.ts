import { Injectable } from '@nestjs/common';
import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { validarCadastroIdentidade } from '../identidades/domain/cadastro-identidade.js';
import { isValidUuid } from '../database/transaction-executors.js';
import { ProcessarConvitesService } from '../administradores/processar-convites.service.js';
import { validarJustificativaAdministrativa } from '../empresas/domain/justificativa-administrativa.js';
import {
  OperacionaisRepository,
  estadosOperacional,
  type FiltrosOperacionais,
} from './operacionais.repository.js';

function objeto(input: unknown, campos: string[]): Record<string, unknown> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !campos.includes(key))
  )
    throw new ApplicationError('VALIDATION', 'Campos inválidos.');
  return input as Record<string, unknown>;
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
function idValido(id: unknown): asserts id is string {
  if (typeof id !== 'string' || !isValidUuid(id))
    throw new ApplicationError('VALIDATION', 'Identificador inválido.');
}

@Injectable()
export class OperacionaisService {
  constructor(
    private readonly repository: OperacionaisRepository,
    private readonly convites: ProcessarConvitesService,
  ) {}

  private autorizar(context: TenantAuthorizationContext, escrita = false) {
    if (
      context.perfil !== 'ADMINISTRADOR' ||
      (escrita &&
        (context.scope !== 'FILIAL' || context.access !== 'READ_WRITE'))
    )
      throw new ApplicationError(
        'AUTHORIZATION',
        'Administração de usuários não autorizada.',
      );
  }
  listar(context: TenantAuthorizationContext, input: unknown) {
    this.autorizar(context);
    const query = objeto(input, ['pagina', 'limite', 'busca', 'estado']);
    const filtros: FiltrosOperacionais = {};
    if (query.busca !== undefined) {
      if (typeof query.busca !== 'string' || query.busca.trim().length > 254)
        throw new ApplicationError('VALIDATION', 'Busca inválida.');
      if (query.busca.trim()) filtros.busca = query.busca.trim();
    }
    if (query.estado !== undefined) {
      const estado = estadosOperacional.find((value) => value === query.estado);
      if (!estado)
        throw new ApplicationError('VALIDATION', 'Situação inválida.');
      filtros.estado = estado;
    }
    return this.repository.listar(
      context,
      inteiro(query.pagina, 1, 100000),
      inteiro(query.limite, 20, 100),
      filtros,
    );
  }
  consultar(context: TenantAuthorizationContext, id: string) {
    this.autorizar(context);
    idValido(id);
    return this.repository.consultar(context, id);
  }
  historico(context: TenantAuthorizationContext, id: string, input: unknown) {
    this.autorizar(context);
    idValido(id);
    const query = objeto(input, ['pagina', 'limite']);
    return this.repository.historico(
      context,
      id,
      inteiro(query.pagina, 1, 100000),
      inteiro(query.limite, 20, 100),
    );
  }
  bloquear(context: TenantAuthorizationContext, id: string, input: unknown) {
    return this.alterarEstado(context, id, 'BLOQUEADA', input);
  }
  desbloquear(context: TenantAuthorizationContext, id: string, input: unknown) {
    return this.alterarEstado(context, id, 'ATIVA', input);
  }
  private alterarEstado(
    context: TenantAuthorizationContext,
    id: string,
    estado: 'ATIVA' | 'BLOQUEADA',
    input: unknown,
  ) {
    this.autorizar(context, true);
    idValido(id);
    return this.repository.alterarEstado(
      context,
      id,
      estado,
      validarJustificativaAdministrativa(input),
    );
  }
  criar(context: TenantAuthorizationContext, input: unknown) {
    this.autorizar(context, true);
    return this.repository.criar(context, validarCadastroIdentidade(input));
  }
  editar(context: TenantAuthorizationContext, id: string, input: unknown) {
    this.autorizar(context, true);
    idValido(id);
    return this.repository.editar(
      context,
      id,
      validarCadastroIdentidade(input),
    );
  }
  transferir(context: TenantAuthorizationContext, id: string, input: unknown) {
    this.autorizar(context, true);
    idValido(id);
    const { filialDestinoId } = objeto(input, ['filialDestinoId']);
    idValido(filialDestinoId);
    return this.repository.transferir(context, id, filialDestinoId);
  }
  async solicitarConvite(context: TenantAuthorizationContext, id: string) {
    this.autorizar(context, true);
    idValido(id);
    await this.repository.solicitarConvite(context, id);
    this.convites.despertar();
    return { estado: 'SOLICITADO' as const };
  }
}
