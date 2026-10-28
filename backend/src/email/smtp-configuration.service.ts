import { Injectable } from '@nestjs/common';
import type { GlobalAuthorizationContext } from '../authorization/authorization-context.js';
import { assertGlobalAuthorization } from '../authorization/assert-global-authorization.js';
import { ApplicationError } from '../common/errors/application-error.js';
import { SmtpConfig } from '../administradores/smtp.gateway.js';
import { SmtpConfigurationRepository } from './smtp-configuration.repository.js';
import { SmtpCredentialsCipher, type SmtpCredentials } from './smtp-credentials.js';
import { resolveSmtpDestination } from './smtp-destination.js';

const fields = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'] as const;

@Injectable()
export class SmtpConfigurationService {
  constructor(
    private readonly repository: SmtpConfigurationRepository,
    private readonly cipher: SmtpCredentialsCipher,
  ) {}

  private async current(context?: GlobalAuthorizationContext) {
    const stored = await this.repository.read(context);
    if (stored) return { credentials: this.cipher.decrypt(stored.dadosCifrados), versao: stored.versao, origem: 'BANCO' as const };
    const credentials = Object.fromEntries(fields.map((field) => [field, process.env[field] ?? ''])) as SmtpCredentials;
    credentials.SMTP_PORT = process.env.SMTP_PORT ?? '587';
    credentials.SMTP_SECURE = process.env.SMTP_SECURE ?? 'false';
    return { credentials, versao: 0, origem: 'AMBIENTE' as const };
  }

  async consultar(context: GlobalAuthorizationContext) {
    assertGlobalAuthorization(context);
    const current = await this.current(context);
    return this.project(current.credentials, current.versao, current.origem);
  }

  private project(credentials: SmtpCredentials, versao: number, origem: 'BANCO' | 'AMBIENTE') {
    return { SMTP_HOST: credentials.SMTP_HOST, SMTP_PORT: credentials.SMTP_PORT,
      SMTP_SECURE: credentials.SMTP_SECURE === 'true', SMTP_USER: credentials.SMTP_USER,
      SMTP_FROM: credentials.SMTP_FROM, senhaConfigurada: Boolean(credentials.SMTP_PASSWORD), versao, origem };
  }

  private config(credentials: SmtpCredentials) {
    return new SmtpConfig({ ...credentials, CONVITE_ACTIVATION_URL: process.env.CONVITE_ACTIVATION_URL,
      NODE_ENV: process.env.NODE_ENV });
  }

  async paraEnvio(): Promise<SmtpConfig> {
    const { credentials } = await this.current();
    return this.config(credentials);
  }

  async salvar(context: GlobalAuthorizationContext, input: unknown) {
    assertGlobalAuthorization(context);
    const invalid = () => new ApplicationError('VALIDATION', 'Configuração SMTP inválida.');
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
    const body = input as Record<string, unknown>;
    if (Object.keys(body).some((key) => ![...fields, 'versao'].includes(key)) ||
      !Number.isSafeInteger(body.versao) || Number(body.versao) < 0 || Number(body.versao) >= 2147483647 ||
      typeof body.SMTP_SECURE !== 'boolean' ||
      fields.filter((field) => field !== 'SMTP_PASSWORD' && field !== 'SMTP_SECURE').some((field) =>
        typeof body[field] !== 'string' || (body[field] as string).length > 254) ||
      (Object.hasOwn(body, 'SMTP_PASSWORD') && (typeof body.SMTP_PASSWORD !== 'string' || body.SMTP_PASSWORD.length > 2048))) throw invalid();
    if (!/^\d{1,5}$/.test(String(body.SMTP_PORT)) ||
      !/^[a-zA-Z0-9.:-]+$/.test(String(body.SMTP_HOST)) ||
      String(body.SMTP_USER).split('').some((character) => character.charCodeAt(0) < 32)) throw invalid();
    const previous = await this.current(context);
    if (body.versao !== previous.versao) throw new ApplicationError('CONFLICT', 'Configuração alterada. Recarregue antes de salvar.');
    const credentials: SmtpCredentials = {
      SMTP_HOST: String(body.SMTP_HOST).trim().toLowerCase(), SMTP_PORT: String(body.SMTP_PORT),
      SMTP_SECURE: String(body.SMTP_SECURE), SMTP_USER: String(body.SMTP_USER).trim(),
      SMTP_FROM: String(body.SMTP_FROM).trim(),
      SMTP_PASSWORD: Object.hasOwn(body, 'SMTP_PASSWORD') ? String(body.SMTP_PASSWORD) : previous.credentials.SMTP_PASSWORD,
    };
    const config = this.config(credentials);
    await resolveSmtpDestination(config.host, config.port);
    const encrypted = this.cipher.encrypt(credentials);
    const versao = await this.repository.save(context, encrypted, previous.versao);
    return this.project(credentials, versao, 'BANCO');
  }
}
