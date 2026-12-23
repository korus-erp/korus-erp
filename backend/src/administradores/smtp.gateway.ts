import { ApplicationError } from '../common/errors/application-error.js';
import { SmtpTransport } from '../email/smtp-transport.js';

export abstract class ConviteEmailGateway {
  abstract enviar(email: string, link: string): Promise<void>;
}

export class SmtpConfig {
  readonly host: string;
  readonly port: number;
  readonly secure: boolean;
  readonly requireTLS: boolean;
  readonly auth?: { user: string; pass: string };
  readonly from: string;
  readonly activationUrl: string;
  constructor(environment: NodeJS.ProcessEnv = process.env) {
    this.host = environment.SMTP_HOST ?? '';
    this.port = Number(environment.SMTP_PORT ?? '587');
    this.secure = environment.SMTP_SECURE === 'true';
    this.from = environment.SMTP_FROM ?? '';
    this.activationUrl = environment.CONVITE_ACTIVATION_URL ?? '';
    const local = ['localhost', '127.0.0.1', '::1'].includes(this.host);
    this.requireTLS = this.port === 587 || environment.NODE_ENV === 'production' || !local;
    if (
      !this.host ||
      /[\s\r\n]/.test(this.host) ||
      !Number.isInteger(this.port) ||
      this.port < 1 ||
      this.port > 65535 ||
      (this.port === 587 && this.secure) ||
      (this.port === 465 && !this.secure) ||
      (environment.SMTP_SECURE !== undefined &&
        !['true', 'false'].includes(environment.SMTP_SECURE)) ||
      !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(this.from) ||
      Boolean(environment.SMTP_USER) !== Boolean(environment.SMTP_PASSWORD)
    ) {
      throw new ApplicationError('VALIDATION', 'Configuração SMTP inválida.');
    }
    let url: URL;
    try {
      url = new URL(this.activationUrl);
    } catch {
      throw new ApplicationError('VALIDATION', 'URL de ativação inválida.');
    }
    const localUrl = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (
      url.username ||
      url.password ||
      url.hash ||
      url.search ||
      !(
        url.protocol === 'https:' ||
        (environment.NODE_ENV !== 'production' &&
          localUrl &&
          url.protocol === 'http:')
      )
    ) {
      throw new ApplicationError('VALIDATION', 'URL de ativação inválida.');
    }
    if (environment.SMTP_USER && environment.SMTP_PASSWORD)
      this.auth = {
        user: environment.SMTP_USER,
        pass: environment.SMTP_PASSWORD,
      };
  }
}

export class SmtpConviteEmailGateway extends ConviteEmailGateway {
  constructor(private readonly config: SmtpConfig, private readonly transport: SmtpTransport) {
    super();
  }
  async enviar(email: string, link: string): Promise<void> {
    await this.transport.enviar(this.config, email, {
      subject: 'Ative sua conta no Korus',
      text: `Você recebeu um convite para acessar o Korus.\nDefina sua senha pelo link abaixo, válido por 24 horas e para uso único:\n${link}\nSe não esperava este convite, ignore esta mensagem.`,
    });
  }
}
