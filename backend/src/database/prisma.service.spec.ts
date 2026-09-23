const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  disconnect: vi.fn(),
  end: vi.fn(),
  pool: vi.fn(),
  adapter: vi.fn(),
  client: vi.fn(),
}));

vi.mock('pg', () => ({
  Pool: class {
    constructor(options: unknown) {
      mocks.pool(options);
    }
    end = mocks.end;
  },
}));
vi.mock('@prisma/adapter-pg', () => ({
  PrismaPg: class {
    constructor(pool: unknown) {
      mocks.adapter(pool);
    }
  },
}));
vi.mock('../generated/prisma/client.js', () => ({
  PrismaClient: class {
    constructor(options: unknown) {
      mocks.client(options);
    }
    $connect = mocks.connect;
    $disconnect = mocks.disconnect;
  },
}));

import { PrismaService } from './prisma.service.js';

describe('PrismaService lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.connect.mockResolvedValue(undefined);
    mocks.disconnect.mockResolvedValue(undefined);
    mocks.end.mockResolvedValue(undefined);
  });

  it('creates one pool and client, connects and closes both', async () => {
    const service = new PrismaService({
      url: 'postgresql://korus_runtime:secret@localhost:5432/korus_dev',
    });
    await service.onModuleInit();
    await service.onModuleDestroy();

    expect(mocks.pool).toHaveBeenCalledOnce();
    expect(mocks.adapter).toHaveBeenCalledOnce();
    expect(mocks.client).toHaveBeenCalledOnce();
    expect(mocks.connect).toHaveBeenCalledOnce();
    expect(mocks.disconnect).toHaveBeenCalledOnce();
    expect(mocks.end).toHaveBeenCalledOnce();
  });

  it('closes the pool even if disconnect fails', async () => {
    mocks.disconnect.mockRejectedValueOnce(new Error('disconnect failed'));
    const service = new PrismaService({
      url: 'postgresql://korus_runtime:secret@localhost:5432/korus_dev',
    });

    await expect(service.onModuleDestroy()).rejects.toThrow('disconnect failed');
    expect(mocks.end).toHaveBeenCalledOnce();
  });

  it('can release the pool after a connection failure', async () => {
    mocks.connect.mockRejectedValueOnce(new Error('database unavailable'));
    const service = new PrismaService({
      url: 'postgresql://korus_runtime:secret@localhost:5432/korus_dev',
    });

    await expect(service.onModuleInit()).rejects.toThrow('database unavailable');
    await service.onModuleDestroy();
    expect(mocks.disconnect).toHaveBeenCalledOnce();
    expect(mocks.end).toHaveBeenCalledOnce();
  });
});
