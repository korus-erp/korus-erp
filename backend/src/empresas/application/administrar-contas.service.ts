import { Injectable } from '@nestjs/common';
import type { GlobalAuthorizationContext } from '../../authorization/authorization-context.js';
import { assertGlobalAuthorization } from '../../authorization/assert-global-authorization.js';
import { ApplicationError } from '../../common/errors/application-error.js';
import { isValidUuid } from '../../database/transaction-executors.js';
import { EmpresasAdministrativasRepository } from '../domain/empresas-administrativas.repository.js';
import { validarJustificativaAdministrativa } from '../domain/justificativa-administrativa.js';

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
    assertGlobalAuthorization(context);
    if (typeof id !== 'string' || !isValidUuid(id))
      throw new ApplicationError('VALIDATION', 'Identificador inválido.');
    const justificativa = validarJustificativaAdministrativa(input);
    if (
      estado === 'BLOQUEADA' &&
      id.toLowerCase() === context.usuarioId.toLowerCase()
    ) {
      throw new ApplicationError(
        'CONFLICT',
        'Não é permitido bloquear a própria conta.',
      );
    }

    return this.empresas.transaction(
      context,
      async (tx) => {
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
      },
      id,
    );
  }
}
