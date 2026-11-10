import {
  Injectable,
  Logger,
  type OnModuleInit,
  type OnModuleDestroy,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { SmtpConfigurationService } from '../email/smtp-configuration.service.js';
import { SmtpTransport } from '../email/smtp-transport.js';
import { RecuperacaoRepository } from './recuperacao.repository.js';

@Injectable()
export class ProcessarRecuperacoesService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ProcessarRecuperacoesService.name);
  private timer?: ReturnType<typeof setInterval>;
  private processamento?: Promise<void>;
  private indisponivel = false;
  constructor(
    private readonly repository: RecuperacaoRepository,
    private readonly configuration: SmtpConfigurationService,
    private readonly transport: SmtpTransport,
  ) {}
  onModuleInit() {
    // Poll independently of HTTP receipts, so SMTP work never reveals whether
    // the submitted email exists through response latency or transport failures.
    this.timer = setInterval(() => {
      if (this.processamento) return;
      this.processamento = this.executar()
        .then(() => {
          this.indisponivel = false;
        })
        .catch(() => {
          if (!this.indisponivel)
            this.logger.warn(
              'Recuperação pendente; processamento será retomado.',
            );
          this.indisponivel = true;
        })
        .finally(() => {
          this.processamento = undefined;
        });
    }, 5_000);
    this.timer.unref();
  }
  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.processamento;
  }
  async executar(): Promise<'VAZIO' | 'ENVIADO' | 'PENDENTE'> {
    // Same persisted SMTP settings, DNS/SSRF protection, TLS and timeouts as invitations.
    const config = await this.configuration.paraEnvio();
    const token = randomBytes(32).toString('base64url');
    const entrega = await this.repository.reservar(
      createHash('sha256').update(token).digest('hex'),
    );
    if (!entrega) return 'VAZIO';
    const url = new URL('nova-senha', config.activationUrl);
    url.hash = new URLSearchParams({ token }).toString();
    try {
      await this.transport.enviar(config, entrega.email, {
        subject: 'Redefina sua senha no Korus',
        text: `Foi solicitada a redefinição da sua senha no Korus.\nO link é de uso único e expira em 30 minutos:\n${url}\nSe não fez esta solicitação, ignore esta mensagem. Sua senha permanece a mesma.`,
      });
    } catch {
      await this.repository.concluir(entrega, false);
      return 'PENDENTE';
    }
    return (await this.repository.concluir(entrega, true))
      ? 'ENVIADO'
      : 'PENDENTE';
  }
}
