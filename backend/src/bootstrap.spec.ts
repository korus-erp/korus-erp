import { AppConfig } from './config/app-config.js';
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
});
