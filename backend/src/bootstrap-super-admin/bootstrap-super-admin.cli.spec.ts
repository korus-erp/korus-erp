import {
  bootstrapErrorMessage,
  resolveMigrationDatabaseUrl,
} from './bootstrap-super-admin.cli.js';

describe('CLI de bootstrap do Super Admin', () => {
  it('aceita somente a URL do migrador separada da URL de runtime', () => {
    expect(
      resolveMigrationDatabaseUrl({
        MIGRATION_DATABASE_URL:
          'postgresql://korus_migrator:secret@localhost:5432/korus',
        DATABASE_URL: 'postgresql://korus_runtime:other@localhost:5432/korus',
      }),
    ).toContain('korus_migrator');

    for (const environment of [
      {},
      {
        MIGRATION_DATABASE_URL:
          'postgresql://korus_runtime:secret@localhost:5432/korus',
      },
      {
        MIGRATION_DATABASE_URL:
          'postgresql://korus_migrator:secret@localhost:5432/korus',
        DATABASE_URL: 'postgresql://korus_migrator:secret@localhost:5432/korus',
      },
    ]) {
      expect(() => resolveMigrationDatabaseUrl(environment)).toThrow(
        /configuração administrativa/i,
      );
    }
  });

  it('não inclui detalhes inesperados ou segredos na mensagem pública', () => {
    const message = bootstrapErrorMessage(
      new Error(
        'senha=segredo hash=scrypt$privado DATABASE_URL=postgresql://privado',
      ),
    );

    expect(message).toBe(
      'Não foi possível provisionar o Super Admin. Nenhuma alteração parcial foi mantida.',
    );
    expect(message).not.toMatch(/segredo|scrypt|postgresql/i);
  });
});
