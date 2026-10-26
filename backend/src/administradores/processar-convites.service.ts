import { Injectable, Logger, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import { AdministradoresRepository } from './administradores.repository.js';
import { EntregarConvitesService } from './entregar-convites.service.js';
import { SmtpConviteEmailGateway } from './smtp.gateway.js';
import { SmtpConfigurationService } from '../email/smtp-configuration.service.js';

/** Drena intenções já confirmadas; reservas e retomadas continuam sob controle do banco. */
@Injectable()
export class ProcessarConvitesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ProcessarConvitesService.name);
  private timer?: ReturnType<typeof setTimeout>;
  private processamento?: Promise<void>;
  private encerrar = false;
  private solicitado = false;
  private indisponivel = false;

  constructor(
    private readonly repository: AdministradoresRepository,
    private readonly configuration: SmtpConfigurationService,
  ) {}

  onModuleInit() {
    this.despertar();
  }

  despertar() {
    if (this.encerrar) return;
    this.solicitado = true;
    if (this.processamento) return;
    this.agendar(0);
  }

  private agendar(atraso: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.solicitado = false;
      this.processamento = this.processar().finally(() => {
        this.processamento = undefined;
        if (!this.encerrar) this.agendar(this.solicitado ? 0 : 5_000);
      });
    }, atraso);
    this.timer.unref();
  }

  private async processar() {
    try {
      // Validar antes de reservar uma intenção. Configuração ausente não derruba a API.
      for (let i = 0; i < 100 && !this.encerrar; i++) {
        // Releitura por mensagem: alterações valem sem reiniciar ou esvaziar o lote.
        const config = await this.configuration.paraEnvio();
        const entrega = new EntregarConvitesService(
          this.repository, new SmtpConviteEmailGateway(config), config.activationUrl,
        );
        const resultado = await entrega.executar();
        this.indisponivel = false;
        if (resultado === 'VAZIO') break;
        if (resultado === 'PENDENTE') {
          this.logger.warn('Envio de convite pendente; haverá nova tentativa automática.');
        }
      }
    } catch {
      // Não serializar erros de SMTP/banco, destinatários ou tokens.
      if (!this.indisponivel) {
        this.logger.warn('Processamento de convites indisponível; intenções permanecem recuperáveis.');
        this.indisponivel = true;
      }
    }
  }

  async onModuleDestroy() {
    this.encerrar = true;
    clearTimeout(this.timer);
    await this.processamento;
  }
}
