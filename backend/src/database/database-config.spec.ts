import { DatabaseConfig } from './database-config.js';

describe('DatabaseConfig', () => {
  it('reads only the runtime URL', () => {
    const config = new DatabaseConfig({
      DATABASE_URL: 'postgresql://korus_runtime:secret@localhost:5432/korus_dev',
      MIGRATION_DATABASE_URL:
        'postgresql://korus_migrator:other@localhost:5432/korus_dev',
    });
    expect(config.url).toContain('korus_runtime');
    expect(config.url).not.toContain('korus_migrator');
  });

  it('rejects absent, malformed and migration credentials without disclosing them', () => {
    for (const environment of [
      {},
      { DATABASE_URL: 'invalid-secret' },
      {
        DATABASE_URL:
          'postgresql://korus_migrator:secret@localhost:5432/korus_dev',
      },
    ]) {
      expect(() => new DatabaseConfig(environment)).toThrow();
      try {
        new DatabaseConfig(environment);
      } catch (error) {
        expect(String(error)).not.toContain('secret');
      }
    }
  });
});
