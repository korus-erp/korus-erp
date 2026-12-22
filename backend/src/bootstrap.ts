import {configurarAnexosHttp} from './ordens-servico/anexos/anexos-http.js';
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import { AppConfig } from './config/app-config.js';
import { StartupConfigurationError } from './config/startup-configuration.error.js';
import { DatabaseConfig } from './database/database-config.js';
import { AuthConfig } from './auth/auth.config.js';
import { configureAuthHttp } from './auth/auth-http.js';
import { LoginRateLimitConfig } from './auth/login-rate-limit.config.js';
import { configurarWhiteLabelHttp } from './white-label/white-label-http.js';

type ApplicationLifecycle = {
  enableShutdownHooks(): unknown;
  listen(port: number, hostname?: string): Promise<unknown>;
  close(): Promise<unknown>;
};

type ApplicationFactory = () => Promise<ApplicationLifecycle>;

const createNestApplication: ApplicationFactory = async () => {
  const rateLimitConfig = new LoginRateLimitConfig();
  new AuthConfig();
  new DatabaseConfig();
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: rateLimitConfig.trustProxy }),
    { abortOnError: false },
  );
  try {
    await configureAuthHttp(app, app.get(AuthConfig));
    await configurarAnexosHttp(app);
    configurarWhiteLabelHttp(app);
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
};

const hasErrorCode = (error: unknown, code: string): boolean => {
  let currentError = error;

  while (currentError instanceof Error) {
    if ('code' in currentError && currentError.code === code) {
      return true;
    }

    currentError = currentError.cause;
  }

  return false;
};

const findStartupConfigurationError = (
  error: unknown,
): StartupConfigurationError | undefined => {
  let currentError = error;

  while (currentError instanceof Error) {
    if (currentError instanceof StartupConfigurationError) {
      return currentError;
    }

    currentError = currentError.cause;
  }

  return undefined;
};

export const getStartupErrorMessage = (error: unknown): string => {
  if (hasErrorCode(error, 'EADDRINUSE')) {
    return 'a porta configurada já está em uso; defina outra porta em PORT';
  }

  const configurationError = findStartupConfigurationError(error);
  if (configurationError) {
    return configurationError.message;
  }

  if (error instanceof Error && error.message.startsWith('PORT inválida:')) {
    return error.message;
  }

  return 'ocorreu uma falha ao inicializar o servidor';
};

export async function bootstrap(
  applicationFactory: ApplicationFactory = createNestApplication,
  config?: AppConfig,
): Promise<void> {
  let app: ApplicationLifecycle | undefined;

  try {
    const applicationConfig = config ?? new AppConfig();
    app = await applicationFactory();
    app.enableShutdownHooks();
    if (process.env.NODE_ENV === 'production') {
      await app.listen(applicationConfig.port, '0.0.0.0');
    } else {
      await app.listen(applicationConfig.port);
    }
  } catch (error) {
    await app?.close().catch(() => undefined);
    const message = getStartupErrorMessage(error);
    const punctuation = message.endsWith('.') ? '' : '.';
    console.error(`Falha ao iniciar o backend: ${message}${punctuation}`);
    process.exitCode = 1;
  }
}
