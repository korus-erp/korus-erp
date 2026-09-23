import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { AppModule } from '../src/app.module.js';
import { bootstrap } from '../src/bootstrap.js';
import { AppConfig } from '../src/config/app-config.js';
import { DatabaseConfig } from '../src/database/database-config.js';
import { PrismaService } from '../src/database/prisma.service.js';

describe('HTTP bootstrap (e2e)', () => {
  it('listens on a dynamic port and serves both routes', async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseConfig)
      .useValue({ url: 'postgresql://korus_runtime:unused@localhost/test' })
      .overrideProvider(PrismaService)
      .useValue({ onModuleInit: vi.fn(), onModuleDestroy: vi.fn() })
      .compile();
    const app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    const previousExitCode = process.exitCode;

    try {
      // Port 0 asks the OS for an available port; production config rejects 0.
      await bootstrap(async () => app, { port: 0 } as AppConfig);
      expect(process.exitCode).toBe(previousExitCode);

      const address = app.getHttpServer().address();
      expect(address).toBeTruthy();
      const port = (address as { port: number }).port;
      expect(port).toBeGreaterThan(0);

      const root = await fetch(`http://127.0.0.1:${port}/`);
      expect(root.status).toBe(200);
      expect(await root.text()).toBe('Hello World!');

      const health = await fetch(`http://127.0.0.1:${port}/health`);
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({ status: 'ok' });
    } finally {
      await app.close();
      process.exitCode = previousExitCode;
    }
  });
});
