import { Injectable } from '@nestjs/common';
import {
  GlobalTransactionExecutor,
  type TrustedEmpresaId,
} from '../database/transaction-executors.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import {
  AuthRepository,
  type CredencialLogin,
  type CredencialVerificada,
  type IdentidadeAutenticada,
} from './auth.repository.js';

type IdentidadePersistida = {
  usuario_id: string;
  perfil: IdentidadeAutenticada['perfil'];
  empresa_id: string | null;
  filial_id: string | null;
};

// Only the fixed database authentication functions supply these validated claims.
function identidade(
  row: IdentidadePersistida | undefined,
): IdentidadeAutenticada | null {
  return row
    ? {
        usuarioId: row.usuario_id,
        perfil: row.perfil,
        empresaId: row.empresa_id as TrustedEmpresaId | null,
        filialId: row.filial_id,
      }
    : null;
}

@Injectable()
export class PrismaAuthRepository extends AuthRepository {
  constructor(private readonly transactions: GlobalTransactionExecutor) {
    super();
  }

  credencial(email: string): Promise<CredencialLogin | null> {
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        const [row] = await tx.$queryRaw<
          Array<{
            usuario_id: string;
            senha_hash: string;
            algoritmo: string;
            versao: string;
          }>
        >`
        SELECT * FROM public.korus_auth_credencial(${email})
      `;
        return row
          ? {
              usuarioId: row.usuario_id,
              senhaHash: row.senha_hash,
              algoritmo: row.algoritmo,
              versao: row.versao,
            }
          : null;
      }),
    );
  }

  criarSessao(
    credencial: CredencialVerificada,
    tokenHash: string,
  ): Promise<IdentidadeAutenticada | null> {
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        const rows = await tx.$queryRaw<IdentidadePersistida[]>`
        SELECT * FROM public.korus_auth_login(${credencial.usuarioId}::uuid, ${credencial.versao}::uuid, ${tokenHash})
      `;
        return identidade(rows[0]);
      }),
    );
  }

  validarSessao(
    tokenHash: string,
    logout: boolean,
  ): Promise<IdentidadeAutenticada | null> {
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        const rows = await tx.$queryRaw<IdentidadePersistida[]>`
        SELECT * FROM public.korus_auth_validar(${tokenHash}, ${logout})
      `;
        // Commit even when invalid, so an observed expiration stays revoked.
        return identidade(rows[0]);
      }),
    );
  }
}
