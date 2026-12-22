import { Injectable, Optional } from '@nestjs/common';
import { PrismaAuditRepositoryFactory } from '../audit/infrastructure/prisma-audit.repository.js';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import { GlobalTransactionExecutor } from '../database/transaction-executors.js';
import { Prisma, type WhiteLabelMidia } from '../generated/prisma/client.js';
import type { MimeMarca, TipoMidia } from './midia.js';
import { validarRascunho } from './tema.js';
import {
  WhiteLabelRepository, type RegistroMidia, type RegistroTema, type WhiteLabelTransaction,
} from './white-label.repository.js';

/** MOD-01 supplies the current company capacity using the same transaction. */
export abstract class WhiteLabelCapability {
  abstract habilitado(tx: Prisma.TransactionClient, empresaId: string): Promise<boolean>;
}

@Injectable()
export class PrismaWhiteLabelCapability extends WhiteLabelCapability {
  async habilitado(tx: Prisma.TransactionClient, empresaId: string): Promise<boolean> {
    const [row] = await tx.$queryRaw<{ habilitado: boolean }[]>`
      SELECT CASE WHEN NULLIF(current_setting('app.white_label_empresa_id', true), '')::UUID = ${empresaId}::UUID
        THEN public.korus_white_label_capacidade_atual() ELSE false END AS habilitado
    `;
    return row?.habilitado === true;
  }
}

function mapearMidia(row: WhiteLabelMidia): RegistroMidia {
  return {
    id: row.id, tipo: row.tipo as TipoMidia, mime: row.mime as MimeMarca,
    tamanho: row.tamanho, chaveObjeto: row.chaveObjeto, etag: row.etag,
  };
}

class PrismaWhiteLabelTransaction implements WhiteLabelTransaction {
  readonly auditoria;
  constructor(
    private readonly tx: Prisma.TransactionClient,
    private readonly empresaId: string,
    readonly nomeEmpresa: string,
    audit: PrismaAuditRepositoryFactory,
    private readonly capability?: WhiteLabelCapability,
  ) {
    this.auditoria = audit.forTransaction(tx);
  }

  async habilitado() {
    return (await this.capability?.habilitado(this.tx, this.empresaId)) === true;
  }

  async tema() {
    const row = await this.tx.whiteLabelTema.findUnique({ where: { empresaId: this.empresaId } });
    return row && {
      revisao: row.revisao, versaoPublicada: row.versaoPublicada,
      rascunho: validarRascunho(row.rascunho),
      publicado: row.publicado === null ? null : validarRascunho(row.publicado),
      logoRascunhoId: row.logoRascunhoId, faviconRascunhoId: row.faviconRascunhoId,
      logoPublicadoId: row.logoPublicadoId, faviconPublicadoId: row.faviconPublicadoId,
    };
  }

  async salvar(tema: RegistroTema) {
    const dados = {
      ...tema,
      rascunho: { ...tema.rascunho },
      publicado: tema.publicado ? { ...tema.publicado } : Prisma.DbNull,
    };
    await this.tx.whiteLabelTema.upsert({
      where: { empresaId: this.empresaId },
      create: { empresaId: this.empresaId, ...dados },
      update: dados,
    });
  }

  async midia(id: string) {
    const row = await this.tx.whiteLabelMidia.findFirst({
      where: { empresaId: this.empresaId, id, removendo: false },
    });
    return row ? mapearMidia(row) : null;
  }

  async reservar(midia: RegistroMidia) {
    await this.tx.whiteLabelMidia.create({ data: { empresaId: this.empresaId, ...midia } });
  }

  async confirmar(id: string, etag: string) {
    const resultado = await this.tx.whiteLabelMidia.updateMany({
      where: { empresaId: this.empresaId, id, etag: null, removendo: false },
      data: { etag },
    });
    if (!resultado.count) throw new ApplicationError('CONFLICT', 'A reserva de mídia não está mais disponível.');
  }

}

@Injectable()
export class PrismaWhiteLabelRepository extends WhiteLabelRepository {
  constructor(
    private readonly executor: GlobalTransactionExecutor,
    private readonly audit: PrismaAuditRepositoryFactory,
    @Optional() private readonly capability?: WhiteLabelCapability,
  ) { super(); }

  async transacao<T>(
    contexto: GlobalAuthorizationContext, empresaId: string, bloquear: boolean,
    operacao: (tx: WhiteLabelTransaction) => Promise<T>,
  ) {
    try {
      return await this.executor.execute(prismaTransactionOperation(async (tx) => {
        await tx.$queryRaw`SELECT public.korus_admin_contexto(${contexto.usuarioId}::UUID)::TEXT`;
        const [empresa] = await tx.$queryRaw<{ nome: string }[]>`
          SELECT public.korus_admin_consultar_empresa(${empresaId}::UUID, ${bloquear})->>'nomeFantasia' AS nome
        `;
        await tx.$queryRaw`SELECT set_config('app.white_label_empresa_id', ${empresaId}, true)`;
        return operacao(new PrismaWhiteLabelTransaction(tx, empresaId, empresa.nome, this.audit, this.capability));
      }));
    } catch (erro) {
      if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2010') {
        const codigo = erro.meta?.code;
        if (codigo === 'K0403') throw new ApplicationError('AUTHORIZATION', 'Administração não autorizada.');
        if (codigo === 'K0404') throw new ApplicationError('NOT_FOUND', 'Empresa não encontrada.');
      }
      throw erro;
    }
  }
}
