import { StartupConfigurationError } from './startup-configuration.error.js';

export const DEFAULT_HTTP_PORT = 3000;
const MIN_HTTP_PORT = 1;
const MAX_HTTP_PORT = 65_535;

export class AppConfig {
  readonly port: number;

  constructor(environment: NodeJS.ProcessEnv = process.env) {
    this.port = AppConfig.parsePort(environment.PORT);
  }

  private static parsePort(value: string | undefined): number {
    if (value === undefined) {
      return DEFAULT_HTTP_PORT;
    }

    const normalizedValue = value.trim();
    const port = Number(normalizedValue);

    if (
      normalizedValue.length === 0 ||
      !/^\d+$/.test(normalizedValue) ||
      !Number.isInteger(port) ||
      port < MIN_HTTP_PORT ||
      port > MAX_HTTP_PORT
    ) {
      throw new StartupConfigurationError(
        'PORT inválida: informe um número inteiro entre 1 e 65535.',
      );
    }

    return port;
  }
}
