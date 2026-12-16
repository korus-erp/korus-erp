import { AppConfig } from './config/app-config.js';
import { StartupConfigurationError } from './config/startup-configuration.error.js';
import { AuthConfig } from './auth/auth.config.js';
import { LoginRateLimitConfig } from './auth/login-rate-limit.config.js';
import { DatabaseConfig } from './database/database-config.js';
import { bootstrap } from './bootstrap.js';

describe('bootstrap', () => {
  afterEach(() => {
    process.exitCode = undefined;
  });

  it('enables native shutdown hooks and listens on the configured port', async () => {
    const app = {
      enableShutdownHooks: vi.fn(),
      listen: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };

    await bootstrap(async () => app, new AppConfig({ PORT: '3100' }));

    expect(app.enableShutdownHooks).toHaveBeenCalledOnce();
    expect(app.listen).toHaveBeenCalledWith(3100);
    expect(app.close).not.toHaveBeenCalled();
    expect(process.exitCode).toBeUndefined();
  });

  it('binds to all interfaces only in production', async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const app = {
      enableShutdownHooks: vi.fn(),
      listen: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };
    try {
      await bootstrap(async () => app, new AppConfig({ PORT: '3333' }));
      expect(app.listen).toHaveBeenCalledWith(3333, '0.0.0.0');
      expect(process.exitCode).toBeUndefined();
    } finally {
      if (previous === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previous;
    }
  });

  it('closes the application and sets a non-zero exit code when the port is busy', async () => {
    const app = {
      enableShutdownHooks: vi.fn(),
      listen: vi.fn().mockRejectedValue(
        Object.assign(new Error('listen failed'), {
          code: 'EADDRINUSE',
        }),
      ),
      close: vi.fn().mockResolvedValue(undefined),
    };
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    await bootstrap(async () => app, new AppConfig({ PORT: '3100' }));

    expect(app.close).toHaveBeenCalledOnce();
    expect(process.exitCode).toBe(1);
    expect(consoleError).toHaveBeenCalledWith(
      'Falha ao iniciar o backend: a porta configurada já está em uso; defina outra porta em PORT.',
    );

    consoleError.mockRestore();
  });

  it('reports initialization failures without exposing internal details', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    await bootstrap(
      async () => {
        throw new Error('internal database detail');
      },
      new AppConfig({ PORT: '3100' }),
    );

    expect(process.exitCode).toBe(1);
    expect(consoleError).toHaveBeenCalledWith(
      'Falha ao iniciar o backend: ocorreu uma falha ao inicializar o servidor.',
    );

    consoleError.mockRestore();
  });

  it('reports objective auth, rate-limit and database configuration errors without leaking values or stack traces', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    const cases: Array<() => unknown> = [
      () =>
        new LoginRateLimitConfig({
          LOGIN_RATE_LIMIT_HMAC_SECRET: '',
          BFF_PROXY_SECRET: 'ab'.repeat(32),
        }),
      () =>
        new LoginRateLimitConfig({
          LOGIN_RATE_LIMIT_HMAC_SECRET: 'segredo-privado-invalido',
          BFF_PROXY_SECRET: 'ab'.repeat(32),
        }),
      () =>
        new LoginRateLimitConfig({
          NODE_ENV: 'production',
          LOGIN_RATE_LIMIT_ENABLED: 'false',
          DATABASE_URL:
            'postgresql://korus_runtime:senha-secreta@postgres:5432/korus_prod',
          AUTH_TRUSTED_ORIGINS: 'https://app.korus.test',
        }),
      () =>
        new AuthConfig({
          NODE_ENV: 'production',
          AUTH_TRUSTED_ORIGINS: 'http://segredo-interno.local:3000',
        }),
      () =>
        new DatabaseConfig({
          DATABASE_URL:
            'postgresql://korus_migrator:senha-super-secreta@db.privado.internal:5432/korus_prod',
        }),
      () => {
        throw new Error('wrapper', {
          cause: new StartupConfigurationError(
            'BFF_PROXY_SECRET ausente: defina 32 bytes aleatórios em 64 caracteres hexadecimais.',
          ),
        });
      },
    ];

    for (const failingConfig of cases) {
      consoleError.mockClear();
      process.exitCode = undefined;
      await bootstrap(
        async () => {
          failingConfig();
          throw new Error('unreachable');
        },
        new AppConfig({ PORT: '3100' }),
      );
      expect(process.exitCode).toBe(1);
      expect(consoleError).toHaveBeenCalledOnce();
      const logged = String(consoleError.mock.calls[0]?.[0] ?? '');
      expect(logged).toMatch(/^Falha ao iniciar o backend: .+\.$/);
      expect(logged).not.toContain('ocorreu uma falha ao inicializar o servidor');
      expect(logged).not.toMatch(
        /segredo-privado|senha-secreta|senha-super-secreta|db\.privado\.internal|segredo-interno|\n\s+at /,
      );
    }

    consoleError.mockRestore();
  });
});
