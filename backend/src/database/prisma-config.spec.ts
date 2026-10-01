import { loadLocalEnv } from '../config/load-local-env.js';

vi.mock('../config/load-local-env.js', () => ({ loadLocalEnv: vi.fn() }));

describe('Prisma CLI configuration', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('uses migration and shadow URLs, never the API URL', async () => {
    vi.stubEnv(
      'DATABASE_URL',
      'postgresql://korus_runtime:runtime@localhost:5432/korus_dev',
    );
    vi.stubEnv(
      'MIGRATION_DATABASE_URL',
      'postgresql://korus_migrator:migration@localhost:5432/korus_dev',
    );
    vi.stubEnv(
      'SHADOW_DATABASE_URL',
      'postgresql://korus_migrator:shadow@localhost:5432/korus_shadow',
    );

    const { default: config } = await import('../../prisma.config.js');
    expect(loadLocalEnv).toHaveBeenCalledWith(new URL('../../../.env', import.meta.url), [
      'MIGRATION_DATABASE_URL',
      'SHADOW_DATABASE_URL',
    ]);
    expect(config.datasource?.url).toContain('korus_migrator:migration');
    expect(config.datasource?.shadowDatabaseUrl).toContain('korus_shadow');
    expect(JSON.stringify(config.datasource)).not.toContain('korus_runtime');
  });

  it('rejects a shadow URL pointing at the migration database', async () => {
    vi.stubEnv(
      'MIGRATION_DATABASE_URL',
      'postgresql://korus_migrator:first@localhost:5432/korus_dev',
    );
    vi.stubEnv(
      'SHADOW_DATABASE_URL',
      'postgresql://korus_migrator:second@localhost:5432/korus_dev',
    );
    await expect(import('../../prisma.config.js')).rejects.toThrow(
      'SHADOW_DATABASE_URL deve apontar para outro banco.',
    );
  });

  it('does not fall back to DATABASE_URL when migration credentials are absent', async () => {
    vi.stubEnv('MIGRATION_DATABASE_URL', '');
    vi.stubEnv('SHADOW_DATABASE_URL', '');
    vi.stubEnv(
      'DATABASE_URL',
      'postgresql://korus_runtime:runtime@localhost:5432/korus_dev',
    );
    const { default: config } = await import('../../prisma.config.js');
    expect(config.datasource?.url).toBe('');
  });

  it('rejects runtime credentials for migrations', async () => {
    vi.stubEnv(
      'MIGRATION_DATABASE_URL',
      'postgresql://korus_runtime:runtime@localhost:5432/korus_dev',
    );
    await expect(import('../../prisma.config.js')).rejects.toThrow(
      'MIGRATION_DATABASE_URL deve usar o usuário korus_migrator.',
    );
  });
});
