import { defineConfig } from 'prisma/config';
import { loadLocalEnv } from './src/config/load-local-env.js';

loadLocalEnv(new URL('../.env', import.meta.url), [
  'MIGRATION_DATABASE_URL',
  'SHADOW_DATABASE_URL',
]);

function migrationUrl(value: string | undefined, name: string): string {
  if (!value) return '';

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} deve ser uma URL PostgreSQL válida.`);
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.pathname.slice(1) ||
    url.username !== 'korus_migrator' ||
    !url.password
  ) {
    throw new Error(`${name} deve usar o usuário korus_migrator.`);
  }
  return value;
}

const url = migrationUrl(process.env.MIGRATION_DATABASE_URL, 'MIGRATION_DATABASE_URL');
const shadowUrl = migrationUrl(process.env.SHADOW_DATABASE_URL, 'SHADOW_DATABASE_URL');

if (url && shadowUrl) {
  const main = new URL(url);
  const shadow = new URL(shadowUrl);
  if (
    main.hostname === shadow.hostname &&
    (main.port || '5432') === (shadow.port || '5432') &&
    main.pathname === shadow.pathname
  ) {
    throw new Error('SHADOW_DATABASE_URL deve apontar para outro banco.');
  }
}

// The CLI never reads DATABASE_URL, which belongs exclusively to the API.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url,
    ...(shadowUrl ? { shadowDatabaseUrl: shadowUrl } : {}),
  },
});
