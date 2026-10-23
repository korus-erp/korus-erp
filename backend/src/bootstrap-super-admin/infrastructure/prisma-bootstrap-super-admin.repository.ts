import type { PrismaClient } from '../../generated/prisma/client.js';
import { PrismaAuditRepositoryFactory } from '../../audit/infrastructure/prisma-audit.repository.js';
import {
  BootstrapSuperAdminConfigurationError,
  BootstrapSuperAdminEmailConflictError,
} from '../bootstrap-super-admin.errors.js';
import {
  BootstrapSuperAdminRepository,
  type BootstrapSuperAdminPersistenceInput,
  type BootstrapSuperAdminResult,
} from '../bootstrap-super-admin.repository.js';

const EXPECTED_PROVISIONING_ROLE = 'korus_migrator';
const BOOTSTRAP_LOCK_NAMESPACE = 1_263_487_059;
const BOOTSTRAP_LOCK_KEY = 33;

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}

export class PrismaBootstrapSuperAdminRepository extends BootstrapSuperAdminRepository {
  constructor(
    private readonly database: PrismaClient,
    private readonly auditFactory = new PrismaAuditRepositoryFactory(),
  ) {
    super();
  }

  async hasSuperAdmin(): Promise<boolean> {
    await this.assertProvisioningRole();
    return (
      (await this.database.usuario.count({
        where: { perfil: 'SUPER_ADMIN' },
      })) > 0
    );
  }

  async provision(
    input: BootstrapSuperAdminPersistenceInput,
  ): Promise<BootstrapSuperAdminResult> {
    await this.assertProvisioningRole();

    try {
      return await this.database.$transaction(async (transaction) => {
        // The lock is scoped to this database transaction. At READ COMMITTED,
        // the existence check below observes the winner after waiting.
        await transaction.$queryRaw<Array<{ acquired: string }>>`
          SELECT pg_advisory_xact_lock(
            ${BOOTSTRAP_LOCK_NAMESPACE}::integer,
            ${BOOTSTRAP_LOCK_KEY}::integer
          )::text AS acquired
        `;

        const existing = await transaction.usuario.findFirst({
          where: { perfil: 'SUPER_ADMIN' },
          select: { id: true },
        });
        if (existing) return { status: 'already-exists' } as const;

        const emailOwner = await transaction.usuario.findUnique({
          where: { email: input.email },
          select: { id: true },
        });
        if (emailOwner) throw new BootstrapSuperAdminEmailConflictError();

        const usuario = await transaction.usuario.create({
          data: {
            email: input.email,
            nome: input.nome,
            perfil: 'SUPER_ADMIN',
            estado: 'ATIVA',
            habilitada: true,
            empresaId: null,
            filialId: null,
            credencial: {
              create: {
                senhaHash: input.senhaHash,
                algoritmo: 'scrypt',
              },
            },
          },
          select: { id: true },
        });

        await this.auditFactory.forTransaction(transaction).append({
          ator: {
            tipo: 'SISTEMA',
            identificadorTecnico: 'korus.bootstrap.super-admin',
          },
          acao: 'CRIAR_SUPER_ADMIN_INICIAL',
          entidade: 'USUARIO',
          entidadeId: usuario.id,
          resultado: 'SUCESSO',
          escopo: 'ADMINISTRATIVO',
          empresaId: null,
          filialId: null,
          antes: null,
          depois: {
            perfil: 'SUPER_ADMIN',
            estado: 'ATIVA',
            habilitada: true,
          },
        });

        return { status: 'created' } as const;
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new BootstrapSuperAdminEmailConflictError();
      }
      throw error;
    }
  }

  private async assertProvisioningRole(): Promise<void> {
    const [identity] = await this.database.$queryRaw<
      Array<{ roleName: string }>
    >`SELECT current_user AS "roleName"`;

    if (identity?.roleName !== EXPECTED_PROVISIONING_ROLE) {
      throw new BootstrapSuperAdminConfigurationError(
        'O bootstrap exige a credencial exclusiva korus_migrator.',
      );
    }
  }
}
