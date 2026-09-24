import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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

export default function setupPersistenceDatabase(): void {
  const runtime = requiredUrl('TEST_DATABASE_URL', 'korus_runtime');
  const migrator = requiredUrl('TEST_MIGRATION_DATABASE_URL', 'korus_migrator');
  if (
    runtime.hostname !== migrator.hostname ||
    (runtime.port || '5432') !== (migrator.port || '5432') ||
    runtime.pathname !== migrator.pathname
  ) {
    throw new Error('As URLs de teste devem apontar para o mesmo banco.');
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
