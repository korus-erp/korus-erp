import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { loadLocalEnv } from '../config/load-local-env.js';
import { BootstrapSuperAdminService } from './bootstrap-super-admin.service.js';
import {
  bootstrapErrorMessage,
  readSecret,
  readText,
  resolveMigrationDatabaseUrl,
} from './bootstrap-super-admin.cli.js';
import { BootstrapSuperAdminConfigurationError } from './bootstrap-super-admin.errors.js';
import { PrismaBootstrapSuperAdminRepository } from './infrastructure/prisma-bootstrap-super-admin.repository.js';

async function main(): Promise<void> {
  if (process.argv.length > 2) {
    throw new BootstrapSuperAdminConfigurationError(
      'O comando não aceita argumentos. Informe os dados somente pelos prompts.',
    );
  }

  loadLocalEnv(new URL('../../../.env', import.meta.url), [
    'DATABASE_URL',
    'MIGRATION_DATABASE_URL',
  ]);
  const migrationUrl = resolveMigrationDatabaseUrl(process.env);
  const pool = new Pool({ connectionString: migrationUrl, max: 4 });
  const database = new PrismaClient({ adapter: new PrismaPg(pool) });

  try {
    await database.$connect();
    const repository = new PrismaBootstrapSuperAdminRepository(database);
    const service = new BootstrapSuperAdminService(repository);

    if (await service.hasSuperAdmin()) {
      console.log(
        'Já existe um Super Admin. Nenhuma conta ou credencial foi alterada.',
      );
      return;
    }

    const nome = await readText('Nome do Super Admin: ');
    const email = await readText('E-mail do Super Admin: ');
    const autorizacao = await readText(
      'Digite PROVISIONAR para confirmar esta operação única: ',
    );
    if (autorizacao !== 'PROVISIONAR') {
      throw new BootstrapSuperAdminConfigurationError('Operação cancelada.');
    }
    let senha = await readSecret('Senha: ');
    let confirmacao = await readSecret('Confirme a senha: ');

    try {
      if (senha !== confirmacao) {
        throw new BootstrapSuperAdminConfigurationError(
          'A confirmação da senha não corresponde.',
        );
      }

      const result = await service.execute({ nome, email, senha });
      console.log(
        result.status === 'created'
          ? 'Super Admin inicial criado com sucesso.'
          : 'Já existe um Super Admin. Nenhuma conta ou credencial foi alterada.',
      );
    } finally {
      senha = '';
      confirmacao = '';
    }
  } finally {
    await database.$disconnect().catch(() => undefined);
    await pool.end().catch(() => undefined);
  }
}

main().catch((error: unknown) => {
  console.error(bootstrapErrorMessage(error));
  process.exitCode = 1;
});
