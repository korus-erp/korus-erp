import { EntregarConfirmacoesService } from '../src/minha-conta/entregar-confirmacoes.service.js';

type Aplicacao = {
  get(type: typeof EntregarConfirmacoesService): EntregarConfirmacoesService;
};

export function rastrearOperacoesDeTeste() {
  const pendentes = new Set<Promise<void>>();

  function acompanhar<T>(operacao: PromiseLike<T>): Promise<T> {
    const resultado = Promise.resolve(operacao);
    const concluida = resultado.then(() => undefined, () => undefined);
    pendentes.add(concluida);
    void concluida.then(() => pendentes.delete(concluida));
    return resultado;
  }

  async function aguardar(): Promise<void> {
    // Uma operação pode registrar outra enquanto termina.
    while (pendentes.size > 0) await Promise.all(pendentes);
  }

  async function prepararProximoCaso(
    sinal: AbortSignal,
    preparar: () => Promise<void>,
  ): Promise<void> {
    await aguardar();
    sinal.throwIfAborted();
    await acompanhar(preparar());
  }

  return { acompanhar, aguardar, prepararProximoCaso };
}

/** Only the fixture's critical section is paused; tests keep the real worker. */
export async function prepararSemEntregaConcorrente(
  app: Aplicacao,
  preparar: () => Promise<void>,
): Promise<void> {
  const entregador = app.get(EntregarConfirmacoesService);
  // The existing Nest lifecycle hook clears its timer and awaits in-flight work.
  await entregador.onModuleDestroy();
  try {
    await preparar();
  } finally {
    entregador.onModuleInit();
  }
}
