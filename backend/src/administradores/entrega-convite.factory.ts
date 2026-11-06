import { Injectable } from '@nestjs/common';
import { AdministradoresRepository } from './administradores.repository.js';
import { EntregarConvitesService } from './entregar-convites.service.js';
import { SmtpConviteEmailGateway } from './smtp.gateway.js';
import { SmtpConfigurationService } from '../email/smtp-configuration.service.js';
import { SmtpTransport } from '../email/smtp-transport.js';

/** Composição de uma entrega com a configuração vigente, antes de reservar a intenção. */
@Injectable()
export class EntregaConviteFactory {
  constructor(
    private readonly repository: AdministradoresRepository,
    private readonly configuration: SmtpConfigurationService,
    private readonly transport: SmtpTransport,
  ) {}

  async criar(): Promise<EntregarConvitesService> {
    const config = await this.configuration.paraEnvio();
    return new EntregarConvitesService(
      this.repository, new SmtpConviteEmailGateway(config, this.transport), config.activationUrl,
    );
  }
}
