import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditRepository, type AuditEvent } from '../audit.repository.js';
import { redactAuditChanges } from '../redact-audit-changes.js';

class PrismaAuditRepository extends AuditRepository {
  constructor(private readonly transaction: Prisma.TransactionClient) {
    super();
  }

  async append(event: AuditEvent): Promise<void> {
    const antes = redactAuditChanges(event.antes);
    const depois = redactAuditChanges(event.depois);
    // No RETURNING: runtime has INSERT only, not access to audit contents.
    await this.transaction.eventoAuditoria.createMany({
      data: [
        {
          atorId: event.atorId,
          acao: event.acao,
          entidade: event.entidade,
          entidadeId: event.entidadeId,
          resultado: event.resultado,
          escopo: event.escopo,
          empresaId: event.empresaId,
          filialId: event.filialId,
          antes: antes === null ? Prisma.DbNull : antes,
          depois: depois === null ? Prisma.DbNull : depois,
        },
      ],
    });
  }
}

/** Infrastructure composition point. Never inject into application/domain. */
@Injectable()
export class PrismaAuditRepositoryFactory {
  forTransaction(transaction: Prisma.TransactionClient): AuditRepository {
    return new PrismaAuditRepository(transaction);
  }
}
