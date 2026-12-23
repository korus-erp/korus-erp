import { Injectable, Optional } from '@nestjs/common';
import {
  GlobalTransactionExecutor,
  TenantTransactionExecutor,
  sessaoInterna,
  type TrustedEmpresaId,
  type TrustedFilialId,
} from '../database/transaction-executors.js';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import {
  AuthRepository,
  type ApresentacaoEmpresa,
  type CredencialLogin,
  type CredencialVerificada,
  type IdentidadeAutenticada,
  type SessaoValidada,
} from './auth.repository.js';
import { LoginRateLimitConfig } from './login-rate-limit.config.js';

type IdentidadePersistida = {
  usuario_id: string;
  usuario_nome?: string;
  perfil: IdentidadeAutenticada['perfil'];
  empresa_id: string | null;
  filial_id: string | null;
};

type SessaoPersistida = IdentidadePersistida & {
  sessao_id: string;
  capacidades: SessaoValidada['capacidades'];
};

// Only the fixed database authentication functions supply these validated claims.
function identidade(
  row: IdentidadePersistida | undefined,
): IdentidadeAutenticada | null {
  return row
    ? {
        usuarioId: row.usuario_id,
        ...(row.usuario_nome ? { nome: row.usuario_nome } : {}),
        perfil: row.perfil,
        empresaId: row.empresa_id as TrustedEmpresaId | null,
        filialId: row.filial_id,
      }
    : null;
}

@Injectable()
export class PrismaAuthRepository extends AuthRepository {
  private readonly rateLimitConfig: LoginRateLimitConfig;

  constructor(
    private readonly transactions: GlobalTransactionExecutor,
    private readonly tenantTransactions: TenantTransactionExecutor,
    @Optional() rateLimitConfig?: LoginRateLimitConfig,
  ) {
    super();
    this.rateLimitConfig = rateLimitConfig ?? new LoginRateLimitConfig();
  }

  apresentacaoEmpresa(
    identity: IdentidadeAutenticada,
  ): Promise<ApresentacaoEmpresa | null> {
    if (!identity.empresaId || identity.perfil === 'SUPER_ADMIN')
      throw new Error('Identidade sem empresa.');
    const { empresaId, usuarioId, perfil, filialId } = identity;
    return this.tenantTransactions.execute(
      empresaId,
      prismaTransactionOperation(async (tx) => {
        const empresa = await tx.empresa.findUnique({
          where: { id: empresaId },
          select: { nomeFantasia: true },
        });
        if (!empresa) return null;
        const filiais = await tx.filial.findMany({
          where: {
            empresaId,
            ativa: true,
            ...(perfil === 'OPERACIONAL' ? { id: filialId! } : {}),
          },
          select: { id: true, nome: true },
          orderBy: [{ nome: 'asc' }, { id: 'asc' }],
        });
        return {
          empresaNomeFantasia: empresa.nomeFantasia,
          filiaisAtivas: filiais,
        };
      }),
      {
        usuarioId,
        perfil,
        filialId:
          perfil === 'OPERACIONAL'
            ? (filialId as TrustedFilialId | null)
            : null,
        access: perfil === 'OPERACIONAL' ? 'READ_WRITE' : 'READ_ONLY',
      },
    );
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
    recibo: string | null,
  ): Promise<IdentidadeAutenticada | null> {
    if (recibo === null) {
      if (this.rateLimitConfig.enabled) {
        return Promise.reject(
          new Error(
            'Recibo de admissão obrigatório quando o rate limit está habilitado.',
          ),
        );
      }
      return this.transactions.execute(
        prismaTransactionOperation(async (tx) => {
          const rows = await tx.$queryRaw<IdentidadePersistida[]>`
          SELECT * FROM public.korus_auth_login(${credencial.usuarioId}::uuid, ${credencial.versao}::uuid, ${tokenHash})
        `;
          return identidade(rows[0]);
        }),
      );
    }
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        const rows = await tx.$queryRaw<IdentidadePersistida[]>`
        SELECT * FROM public.korus_auth_login_limitado(${credencial.usuarioId}::uuid, ${credencial.versao}::uuid, ${tokenHash}, ${recibo}::uuid)
      `;
        return identidade(rows[0]);
      }),
    );
  }

  validarSessao(
    tokenHash: string,
    logout: boolean,
  ): Promise<SessaoValidada | null> {
    return this.transactions.execute(
      prismaTransactionOperation(async (tx) => {
        const [row] = await tx.$queryRaw<SessaoPersistida[]>`
          SELECT * FROM public.korus_auth_validar_com_fotografia(${tokenHash}, ${logout})
        `;
        // Commit even when invalid, so an observed expiration stays revoked.
        const validada = identidade(row);
        return validada && {
          ...validada,
          [sessaoInterna]: row.sessao_id,
          capacidades: row.capacidades,
        };
      }),
    );
  }
}
