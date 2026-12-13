import { afterEach, describe, expect, it, vi } from 'vitest';
import { StartupConfigurationError } from '../config/startup-configuration.error.js';
import { ExpirarVendasService } from './expirar-vendas.service.js';

describe('Ciclo de expiração de vendas', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('exige conexão dedicada em produção', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VENDAS_EXPIRACAO_DATABASE_URL', '');
    const job = new ExpirarVendasService();
    expect(() => job.onModuleInit()).toThrow(StartupConfigurationError);
    expect(() => job.conectar('URL inválida')).toThrow(StartupConfigurationError);
  });

  it('executa na inicialização, a cada 60 segundos e para no encerramento', async () => {
    vi.useFakeTimers();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VENDAS_EXPIRACAO_DATABASE_URL', 'conexao-simulada');
    const job = new ExpirarVendasService();
    vi.spyOn(job, 'conectar').mockImplementation(() => undefined);
    const executar = vi.spyOn(job, 'executar').mockResolvedValue(0);
    job.onModuleInit();
    expect(executar).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(59999);
    expect(executar).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(executar).toHaveBeenCalledTimes(2);
    await job.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(60000);
    expect(executar).toHaveBeenCalledTimes(2);
  });
});
