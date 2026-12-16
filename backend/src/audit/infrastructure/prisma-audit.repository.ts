import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditRepository, type AuditEvent } from '../audit.repository.js';
import { redactAuditChanges } from '../redact-audit-changes.js';

class PrismaAuditRepository extends AuditRepository {
  constructor(private readonly transaction: Prisma.TransactionClient) {
    super();
  }

  async append(event: AuditEvent): Promise<void> {
    await this.appendMany([event]);
  }

  async appendMany(events: readonly AuditEvent[]): Promise<void> {
    if (!events.length) return;
    // No RETURNING: runtime has INSERT only, not access to audit contents.
    await this.transaction.eventoAuditoria.createMany({
      data: events.map((event) => {
        const antes = redactAuditChanges(event.antes);
        const depois = redactAuditChanges(event.depois);
        return {
          ocorridoEm: event.ocorridoEm,
          atorTipo: event.ator.tipo,
          atorUsuarioId:
            event.ator.tipo === 'USUARIO' ? event.ator.usuarioId : null,
          atorIdentificadorTecnico:
            event.ator.tipo === 'SISTEMA'
              ? event.ator.identificadorTecnico
              : null,
          acao: event.acao,
          entidade: event.entidade,
          entidadeId: event.entidadeId,
          resultado: event.resultado,
          escopo: event.escopo,
          empresaId: event.empresaId,
          filialId: event.filialId,
          antes: antes === null ? Prisma.DbNull : antes,
          depois: depois === null ? Prisma.DbNull : depois,
        };
      }),
    });
  }
}

/** Infrastructure composition point. Never inject into application/domain. */
@Injectable()
export class PrismaAuditRepositoryFactory {
  forTransaction(transaction: Prisma.TransactionClient): AuditRepository {
    return new PrismaAuditRepository(transaction);
  }

  appendMany(
    transaction: Prisma.TransactionClient,
    events: readonly AuditEvent[],
  ): Promise<void> {
    return new PrismaAuditRepository(transaction).appendMany(events);
  }
}
