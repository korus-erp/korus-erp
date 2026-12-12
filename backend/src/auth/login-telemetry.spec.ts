import { LoginTelemetry } from './login-telemetry.js';
import { Logger } from '@nestjs/common';
import type { LoginPurgeResult } from './login-rate-limit.repository.js';

const batch = (values: Partial<LoginPurgeResult> = {}): LoginPurgeResult => ({
  counters: 0,
  receipts: 0,
  telemetry: 0,
  bytes: 0,
  estimatedRows: 0,
  remaining: false,
  contended: false,
  ...values,
});

describe('continuidade do ciclo de expurgo de login', () => {
  beforeEach(() =>
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
  );
  afterEach(() => vi.restoreAllMocks());
  it('continua após exclusão parcial quando há trabalho restante', async () => {
    const repository = {
      admit: vi.fn(),
      metrics: vi.fn(),
      purge: vi
        .fn()
        .mockResolvedValueOnce(
          batch({ counters: 250, remaining: true, contended: true }),
        )
        .mockResolvedValueOnce(batch({ counters: 500, remaining: true }))
        .mockResolvedValueOnce(batch({ counters: 1 })),
    };
    await new LoginTelemetry(repository).purge();
    expect(repository.purge).toHaveBeenCalledTimes(3);
  });
  it('adia contenção sem progresso, retoma no próximo ciclo e não sobrepõe execuções', async () => {
    const repository = {
      admit: vi.fn(),
      metrics: vi.fn(),
      purge: vi
        .fn()
        .mockResolvedValueOnce(batch({ remaining: true, contended: true }))
        .mockResolvedValueOnce(batch({ counters: 1 })),
    };
    const telemetry = new LoginTelemetry(repository);
    const first = telemetry.purge();
    expect(telemetry.purge()).toBe(first);
    await first;
    expect(repository.purge).toHaveBeenCalledTimes(1);
    await telemetry.purge();
    expect(repository.purge).toHaveBeenCalledTimes(2);
  });
  it('não ultrapassa vinte lotes mesmo com progresso parcial contínuo', async () => {
    const repository = {
      admit: vi.fn(),
      metrics: vi.fn(),
      purge: vi
        .fn()
        .mockResolvedValue(
          batch({ counters: 1, remaining: true, contended: true }),
        ),
    };
    const telemetry = new LoginTelemetry(repository);
    await telemetry.purge();
    expect(repository.purge).toHaveBeenCalledTimes(20);
  });
});
