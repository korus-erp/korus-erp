import { Injectable } from '@nestjs/common';
import type { GlobalAuthorizationContext } from '../../authorization/authorization-context.js';
import { ApplicationError } from '../../common/errors/application-error.js';
import { isValidUuid } from '../../database/transaction-executors.js';
import { EmpresasAdministrativasRepository } from '../domain/empresas-administrativas.repository.js';
import { validarJustificativaAdministrativa } from '../domain/justificativa-administrativa.js';

function autorizar(context: GlobalAuthorizationContext): void {
  if (
    context?.scope !== 'GLOBAL' ||
    context.perfil !== 'SUPER_ADMIN' ||
    context.state?.usuario !== 'ATIVA' ||
    !isValidUuid(context.usuarioId)
  )
    throw new ApplicationError(
      'AUTHORIZATION',
      'Acesso administrativo necessário.',
    );
}

@Injectable()
export class AdministrarContasService {
  constructor(private readonly empresas: EmpresasAdministrativasRepository) {}

  bloquear(context: GlobalAuthorizationContext, id: string, input: unknown) {
    return this.alterarEstado(context, id, 'BLOQUEADA', input);
  }

  desbloquear(context: GlobalAuthorizationContext, id: string, input: unknown) {
    return this.alterarEstado(context, id, 'ATIVA', input);
  }

  private async alterarEstado(
    context: GlobalAuthorizationContext,
    id: string,
    estado: 'ATIVA' | 'BLOQUEADA',
    input: unknown,
  ) {
    autorizar(context);
    if (typeof id !== 'string' || !isValidUuid(id))
      throw new ApplicationError('VALIDATION', 'Identificador inválido.');
    const justificativa = validarJustificativaAdministrativa(input);

    return this.empresas.transaction(context, async (tx) => {
      const alteracao = await tx.alterarEstadoConta(id, estado);
      await tx.auditoria.append({
        ator: { tipo: 'USUARIO', usuarioId: context.usuarioId },
        acao: estado === 'BLOQUEADA' ? 'BLOQUEAR_CONTA' : 'DESBLOQUEAR_CONTA',
        entidade: 'USUARIO',
        entidadeId: id,
        resultado: 'SUCESSO',
        escopo: 'ADMINISTRATIVO',
        empresaId: alteracao.empresaId,
        filialId: null,
        antes: alteracao.antes,
        depois: { ...alteracao.depois, justificativa },
      });
      return { id, ...alteracao.depois };
    });
  }
}
