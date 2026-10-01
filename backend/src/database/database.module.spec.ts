import { Test } from '@nestjs/testing';
import { DatabaseConfig } from './database-config.js';
import { DatabaseModule } from './database.module.js';
import { PrismaService } from './prisma.service.js';
import {
  GlobalTransactionExecutor,
  InternalTenantTransactionExecutor,
  TenantTransactionExecutor,
} from './transaction-executors.js';

describe('DatabaseModule', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('resolves the real configuration provider without connecting to PostgreSQL', async () => {
    vi.stubEnv(
      'DATABASE_URL',
      'postgresql://korus_runtime:unused@localhost:5432/korus_test',
    );

    const moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule],
    })
      .overrideProvider(PrismaService)
      .useValue({ onModuleInit: vi.fn(), onModuleDestroy: vi.fn() })
      .compile();

    try {
      await moduleRef.init();
      expect(moduleRef.get(DatabaseConfig).url).toContain('korus_runtime');
      expect(moduleRef.get(GlobalTransactionExecutor)).toBeDefined();
      expect(moduleRef.get(TenantTransactionExecutor)).toBeDefined();
      expect(moduleRef.get(InternalTenantTransactionExecutor)).toBeDefined();
    } finally {
      await moduleRef.close();
    }
  });
});
