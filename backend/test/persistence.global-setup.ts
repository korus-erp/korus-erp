import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

function requiredUrl(name: string, expectedUsername: string): URL {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} deve apontar para um PostgreSQL descartável.`);
  }

  const url = new URL(value);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.username !== expectedUsername ||
    !url.password ||
    !url.pathname.toLowerCase().includes('test')
  ) {
    throw new Error(`${name} deve usar um banco cujo nome contenha "test".`);
  }
  return url;
}

async function assertEmptyApplicationSchema(migrator: URL): Promise<void> {
  const pool = new Pool({ connectionString: migrator.toString(), max: 1 });
  try {
    const result = await pool.query<{ object_count: string }>(`
      SELECT COUNT(*)::text AS object_count
      FROM pg_class AS relation
      JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = 'public'
        AND relation.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
    `);
    const objectCount = Number(result.rows[0]?.object_count ?? '0');
    if (objectCount !== 0) {
      throw new Error(
        `A prova em banco limpo exige o schema public vazio; encontrados ${objectCount} objetos.`,
      );
    }
  } finally {
    await pool.end();
  }
}

export default async function setupPersistenceDatabase(): Promise<void> {
  const runtime = requiredUrl('TEST_DATABASE_URL', 'korus_runtime');
  const migrator = requiredUrl('TEST_MIGRATION_DATABASE_URL', 'korus_migrator');
  if (
    runtime.hostname !== migrator.hostname ||
    (runtime.port || '5432') !== (migrator.port || '5432') ||
    runtime.pathname !== migrator.pathname
  ) {
    throw new Error('As URLs de teste devem apontar para o mesmo banco.');
  }

  if (process.env.TEST_REQUIRE_EMPTY_DATABASE === 'true') {
    await assertEmptyApplicationSchema(migrator);
  }

  const backendDirectory = fileURLToPath(new URL('..', import.meta.url));
  const prismaCli = fileURLToPath(
    new URL('../node_modules/prisma/build/index.js', import.meta.url),
  );
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: backendDirectory,
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: migrator.toString(),
      SHADOW_DATABASE_URL: '',
    },
    stdio: 'inherit',
  });
}
