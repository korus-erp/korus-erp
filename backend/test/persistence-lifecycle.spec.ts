import { EntregarConfirmacoesService } from '../src/minha-conta/entregar-confirmacoes.service.js';
import { prepararSemEntregaConcorrente } from './persistence-lifecycle.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function entregador() {
  // Only the SQL/SMTP operation is stubbed; its real timer and lifecycle run.
  const service = new EntregarConfirmacoesService(
    {} as never,
    {} as never,
    {} as never,
  );
  const executar = vi.spyOn(service, 'executar').mockResolvedValue();
  return { service, executar, app: { get: () => service } };
}

function pendencia() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((resolver, rejeitar) => {
    resolve = () => resolver();
    reject = rejeitar;
  });
  return { promise, resolve, reject };
}

it('aguarda a operação em andamento antes da preparação e retoma o timer sem sobreposição', async () => {
  const { service, executar, app } = entregador();
  const pendente = pendencia();
  executar.mockReturnValueOnce(pendente.promise);
  const preparar = vi.fn().mockResolvedValue(undefined);
  service.onModuleInit();
  try {
    await vi.advanceTimersByTimeAsync(5000);
    expect(executar).toHaveBeenCalledTimes(1);
    const preparacao = prepararSemEntregaConcorrente(app, preparar);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(preparar).not.toHaveBeenCalled();
    expect(executar).toHaveBeenCalledTimes(1);
    pendente.resolve();
    await preparacao;
    expect(preparar).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(executar).toHaveBeenCalledTimes(2);
  } finally {
    pendente.resolve();
    await service.onModuleDestroy();
  }
});

it('mantém a preparação livre de entregas e retoma o processamento após falha do fixture', async () => {
  const { service, executar, app } = entregador();
  const preparar = pendencia();
  const failure = new Error('falha sintética de preparação');
  service.onModuleInit();
  try {
    const preparacao = prepararSemEntregaConcorrente(
      app,
      () => preparar.promise,
    );
    const rejeicao = expect(preparacao).rejects.toBe(failure);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(executar).not.toHaveBeenCalled();
    preparar.reject(failure);
    await rejeicao;
    await vi.advanceTimersByTimeAsync(5000);
    expect(executar).toHaveBeenCalledTimes(1);
  } finally {
    await service.onModuleDestroy();
  }
});
