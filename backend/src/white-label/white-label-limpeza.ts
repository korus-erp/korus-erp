import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { prismaTransactionOperation } from '../database/prisma-transaction-executors.js';
import { GlobalTransactionExecutor } from '../database/transaction-executors.js';
import { WhiteLabelStorage } from './white-label.storage.js';

type Residuo = { empresa: string; midia: string; chave: string; token: string };

@Injectable()
export class WhiteLabelLimpeza implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WhiteLabelLimpeza.name);
  private timer?: ReturnType<typeof setInterval>;
  private emAndamento?: Promise<void>;

  constructor(private readonly executor: GlobalTransactionExecutor, private readonly storage: WhiteLabelStorage) {}

  onModuleInit() {
    if (!this.storage.configurado) return;
    this.iniciar();
    this.timer = setInterval(() => this.iniciar(), 60_000).unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.emAndamento;
  }

  private iniciar() {
    if (this.emAndamento) return;
    this.emAndamento = this.executar()
      .catch(() => this.logger.warn('A limpeza de mídia de marca será tentada novamente.'))
      .finally(() => { this.emAndamento = undefined; });
  }

  private async executar() {
    const lote = await this.executor.execute(prismaTransactionOperation((tx) =>
      tx.$queryRaw<Residuo[]>`SELECT * FROM public.korus_white_label_reservar_limpeza()`,
    ));
    await Promise.all(lote.map(async ({ empresa, midia, chave, token }) => {
      try {
        await this.storage.remover(chave);
        await this.executor.execute(prismaTransactionOperation((tx) =>
          tx.$queryRaw`SELECT public.korus_white_label_concluir_limpeza(
            ${empresa}::UUID, ${midia}::UUID, ${token}::UUID
          )::TEXT`,
        ));
      } catch {
        this.logger.warn('Um objeto de marca permanece pendente de limpeza.');
      }
    }));
  }
}
