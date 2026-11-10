import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { loadLocalEnv } from '../config/load-local-env.js';
import {
  DevelopmentSeeder,
  SeedError,
  validateSeedPassword,
  validateSeedTarget,
} from './development-seeder.js';
import { seedCompanies } from './seed-data.js';

async function main() {
  if (process.argv.length > 2)
    throw new SeedError('O comando seed:dev não aceita argumentos.');
  loadLocalEnv(new URL('../../../.env', import.meta.url), [
    'MIGRATION_DATABASE_URL',
  ]);
  loadLocalEnv(new URL('../../../.env.seed.local', import.meta.url), [
    'KORUS_DEV_SEED_PASSWORD',
  ]);
  const target = validateSeedTarget(process.env);
  const password = validateSeedPassword(process.env.KORUS_DEV_SEED_PASSWORD);
  const pool = new Pool({ connectionString: target, max: 2 });
  const database = new PrismaClient({ adapter: new PrismaPg(pool) });
  try {
    await database.$connect();
    const result = await new DevelopmentSeeder(database).run(password);
    console.log(
      result === 'created'
        ? 'Seed de desenvolvimento criado no korus_dev.'
        : 'Seed de desenvolvimento já existe; nenhum dado foi alterado.',
    );
    for (const company of seedCompanies) {
      console.log(
        `${company.name}: ${company.branches.length} filiais, ${company.branches.length + 1} usuários; login ${company.admin.email}.`,
      );
    }
    console.log(
      'A senha local está em KORUS_DEV_SEED_PASSWORD; nenhum convite foi solicitado.',
    );
  } finally {
    await database.$disconnect().catch(() => undefined);
    await pool.end().catch(() => undefined);
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof SeedError
      ? error.message
      : 'Não foi possível aplicar o seed. Verifique conexão, migrações e integridade do korus_dev. Nenhuma carga parcial foi mantida.',
  );
  process.exitCode = 1;
});
