import { Inject, Injectable } from '@nestjs/common';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { assertGlobalAuthorization } from '../authorization/assert-global-authorization.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { SmtpConfig } from '../administradores/smtp.gateway.js';
import { SmtpConfigurationRepository } from './smtp-configuration.repository.js';
import { SmtpCredentialsCipher } from './smtp-credentials.js';
import { SmtpTransport } from './smtp-transport.js';

@Injectable()
export class SmtpTestService {
  constructor(
    @Inject(SmtpConfigurationRepository) private readonly repository: Pick<SmtpConfigurationRepository, 'reserveTest' | 'finishTest'>,
    private readonly cipher: SmtpCredentialsCipher,
    private readonly transport: SmtpTransport,
  ) {}

  async testar(context: GlobalAuthorizationContext, input: unknown) {
    assertGlobalAuthorization(context);
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ApplicationError('VALIDATION', 'Teste SMTP inválido.');
    const body = input as Record<string, unknown>;
    if (Object.keys(body).some((key) => !['destinatario', 'versao'].includes(key)) ||
      typeof body.destinatario !== 'string' || body.destinatario.length > 254 ||
      body.destinatario.split('').some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127) ||
      !/^[^\s@<>,;:"\\]+@[^\s@<>,;:"\\]+\.[^\s@<>,;:"\\]+$/.test(body.destinatario.trim()) ||
      !Number.isSafeInteger(body.versao) || Number(body.versao) < 1 || Number(body.versao) >= 2147483647) {
      throw new ApplicationError('VALIDATION', 'Teste SMTP inválido.');
    }
    const reservation = await this.repository.reserveTest(context, Number(body.versao));
    let aceito = false;
    try {
      const config = new SmtpConfig({ ...this.cipher.decrypt(reservation.dadosCifrados),
        NODE_ENV: process.env.NODE_ENV, CONVITE_ACTIVATION_URL: process.env.CONVITE_ACTIVATION_URL });
      await this.transport.enviar(config, body.destinatario.trim(), {
        subject: 'Teste de envio de e-mail do Korus',
        text: 'Este é um teste da configuração de envio de e-mails do Korus, solicitado por um Super Admin. Nenhuma ação é necessária.',
      });
      aceito = true;
    } catch {
      // Não persistir destinatário, mensagem, credenciais ou resposta do provedor.
    }
    await this.repository.finishTest(context, reservation.tentativaId, aceito);
    if (!aceito) throw new ApplicationError('INTERNAL', 'O servidor SMTP não confirmou o envio.');
    return { estado: 'ACEITO_SMTP' as const };
  }
}
