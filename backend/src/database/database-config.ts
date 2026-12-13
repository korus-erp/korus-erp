import { StartupConfigurationError } from '../config/startup-configuration.error.js';

export class DatabaseConfig {
  readonly url: string;

  constructor(environment: NodeJS.ProcessEnv = process.env) {
    const value = environment.DATABASE_URL;
    if (!value) {
      throw new StartupConfigurationError(
        'DATABASE_URL ausente: defina a conexão PostgreSQL da API.',
      );
    }

    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new StartupConfigurationError(
        'DATABASE_URL inválida: informe uma URL PostgreSQL válida.',
      );
    }

    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      !url.pathname.slice(1) ||
      url.username !== 'korus_runtime' ||
      !url.password
    ) {
      throw new StartupConfigurationError(
        'DATABASE_URL inválida: deve apontar para PostgreSQL com o usuário korus_runtime.',
      );
    }

    this.url = value;
  }
}
