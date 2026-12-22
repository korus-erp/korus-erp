import { Injectable } from '@nestjs/common';
import type { TenantReadAuthorizationContext } from '../authorization/authorization-context.js';
import { AuthorizedTenantTransactionExecutor } from '../authorization/authorized-transaction-executor.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import { GlobalTransactionExecutor } from '../database/transaction-executors.js';
import type { TipoMidia } from './midia.js';
import type { RegistroMidia } from './white-label.repository.js';

export interface RegistroPublicacao {
  versao: number;
  tema: unknown;
  temLogo: boolean;
  temFavicon?: boolean;
}

@Injectable()
export class PublicacaoRepository {
  constructor(
    private readonly tenant: AuthorizedTenantTransactionExecutor,
    private readonly global: GlobalTransactionExecutor,
  ) {}

  porSessao(contexto: TenantReadAuthorizationContext): Promise<RegistroPublicacao | null>;
  porSessao(contexto: TenantReadAuthorizationContext, tipo: TipoMidia, versao: number): Promise<RegistroMidia | null>;
  porSessao(contexto: TenantReadAuthorizationContext, tipo?: TipoMidia, versao?: number) {
    return this.tenant.read(contexto, prismaTransactionOperation(async (tx) => {
      const [row] = await tx.$queryRaw<{ resultado: RegistroPublicacao | RegistroMidia | null }[]>`
        SELECT public.korus_white_label_publicado(${tipo ?? null}::TEXT, ${versao ?? null}::INTEGER) AS resultado
      `;
      return row.resultado;
    }), { sqlReadOnly: true });
  }

  porLink(hash: string): Promise<RegistroPublicacao | null>;
  porLink(hash: string, versao: number): Promise<RegistroMidia | null>;
  porLink(hash: string, versao?: number) {
    return this.global.execute(prismaTransactionOperation(async (tx) => {
      const [row] = await tx.$queryRaw<{ resultado: RegistroPublicacao | RegistroMidia | null }[]>`
        SELECT public.korus_white_label_proposta(
          ${hash}::CHAR(64), ${versao === undefined ? null : 'logo'}::TEXT, ${versao ?? null}::INTEGER
        ) AS resultado
      `;
      return row.resultado;
    }));
  }
}
