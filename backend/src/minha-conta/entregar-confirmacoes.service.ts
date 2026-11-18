import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { hashToken } from '../auth/auth.service.js';
import { SmtpConfigurationService } from '../email/smtp-configuration.service.js';
import { SmtpTransport } from '../email/smtp-transport.js';
import { ContaRepository } from './conta.repository.js';

@Injectable()
export class EntregarConfirmacoesService
  implements OnModuleInit, OnModuleDestroy
{
  private timer?: ReturnType<typeof setInterval>;
  private ativa?: Promise<void>;
  private readonly logger = new Logger(EntregarConfirmacoesService.name);
  constructor(
    private readonly contas: ContaRepository,
    private readonly config: SmtpConfigurationService,
    private readonly smtp: SmtpTransport,
  ) {}
  onModuleInit() {
    this.timer = setInterval(() => {
      if (!this.ativa)
        this.ativa = this.executar()
          .catch(() => {
            this.logger.warn('Entrega de confirmação pendente.');
          })
          .finally(() => {
            this.ativa = undefined;
          });
    }, 5000);
    this.timer.unref();
  }
  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.ativa;
  }
  async executar() {
    const atual = randomBytes(24).toString('base64url');
    const novo = randomBytes(24).toString('base64url');
    const entrega = await this.contas.reservar(
      hashToken(atual),
      hashToken(novo),
    );
    if (!entrega) return;
    const config = await this.config.paraEnvio();
    for (const [email, tipo, codigo] of [
      [entrega.atual, 'atual', atual],
      [entrega.novo, 'novo', novo],
    ]) {
      await this.smtp.enviar(config, email, {
        subject: 'Confirmação de e-mail do Korus',
        text: `Para confirmar a troca em Minha conta, use o código do e-mail ${tipo}: ${codigo}\nSe não solicitou a troca, ignore esta mensagem. Não compartilhe o código.`,
      });
    }
    await this.contas.entregue(entrega.id);
  }
}
