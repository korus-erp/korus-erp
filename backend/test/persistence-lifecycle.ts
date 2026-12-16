import { EntregarConfirmacoesService } from '../src/minha-conta/entregar-confirmacoes.service.js';

type Aplicacao = {
  get(type: typeof EntregarConfirmacoesService): EntregarConfirmacoesService;
};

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
