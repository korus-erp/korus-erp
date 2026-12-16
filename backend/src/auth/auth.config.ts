import { StartupConfigurationError } from '../config/startup-configuration.error.js';

export class AuthConfig {
  readonly origins: string[];
  readonly secure: boolean;

  constructor(environment: NodeJS.ProcessEnv = process.env) {
    this.origins = (environment.AUTH_TRUSTED_ORIGINS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    for (const origin of this.origins) {
      let parsed: URL;
      try {
        parsed = new URL(origin);
      } catch {
        throw new StartupConfigurationError(
          'AUTH_TRUSTED_ORIGINS inválida: informe origens HTTP/HTTPS explícitas.',
        );
      }
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        parsed.origin !== origin ||
        origin.includes('*')
      ) {
        throw new StartupConfigurationError(
          'AUTH_TRUSTED_ORIGINS inválida: informe origens HTTP/HTTPS explícitas, sem caminho ou curinga.',
        );
      }
    }
    if (
      environment.AUTH_COOKIE_SECURE !== undefined &&
      !['true', 'false'].includes(environment.AUTH_COOKIE_SECURE)
    ) {
      throw new StartupConfigurationError(
        'AUTH_COOKIE_SECURE inválida: informe true ou false.',
      );
    }
    this.secure =
      environment.NODE_ENV === 'production' ||
      environment.AUTH_COOKIE_SECURE === 'true';
    if (environment.NODE_ENV === 'production') {
      if (!this.origins.length) {
        throw new StartupConfigurationError(
          'AUTH_TRUSTED_ORIGINS ausente: produção exige origens HTTPS explícitas.',
        );
      }
      if (this.origins.some((origin) => !origin.startsWith('https://'))) {
        throw new StartupConfigurationError(
          'AUTH_TRUSTED_ORIGINS inválida: produção exige origens HTTPS explícitas.',
        );
      }
    }
  }
}
