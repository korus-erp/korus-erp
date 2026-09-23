export class DatabaseConfig {
  readonly url: string;

  constructor(environment: NodeJS.ProcessEnv = process.env) {
    const value = environment.DATABASE_URL;
    if (!value) {
      throw new Error('DATABASE_URL deve ser definida para a API.');
    }

    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error('DATABASE_URL deve ser uma URL PostgreSQL válida.');
    }

    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      !url.pathname.slice(1) ||
      url.username !== 'korus_runtime' ||
      !url.password
    ) {
      throw new Error(
        'DATABASE_URL deve apontar para PostgreSQL com o usuário korus_runtime.',
      );
    }

    this.url = value;
  }
}
