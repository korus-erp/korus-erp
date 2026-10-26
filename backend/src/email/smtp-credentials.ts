import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { ApplicationError } from '../common/errors/application-error.js';

export type SmtpCredentials = {
  SMTP_HOST: string;
  SMTP_PORT: string;
  SMTP_SECURE: string;
  SMTP_USER: string;
  SMTP_PASSWORD: string;
  SMTP_FROM: string;
};

export class SmtpCredentialsCipher {
  private key(encoded = process.env.SMTP_ENCRYPTION_KEY) {
    if (!encoded || !/^[a-f0-9]{64}$/i.test(encoded)) {
      throw new ApplicationError('INTERNAL', 'Chave de criptografia SMTP indisponível.');
    }
    return Buffer.from(encoded, 'hex');
  }

  encrypt(credentials: SmtpCredentials): string {
    const key = this.key();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from('korus.smtp.v1'));
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(credentials), 'utf8'), cipher.final()]);
    return JSON.stringify({ version: 1, keyId: createHash('sha256').update(key).digest('hex').slice(0, 16),
      iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: ciphertext.toString('base64') });
  }

  decrypt(envelope: string): SmtpCredentials {
    try {
      const value = JSON.parse(envelope) as { version: number; keyId: string; iv: string; tag: string; data: string };
      const keys = [this.key()];
      if (process.env.SMTP_ENCRYPTION_PREVIOUS_KEY) keys.push(this.key(process.env.SMTP_ENCRYPTION_PREVIOUS_KEY));
      const key = keys.find((candidate) => value.keyId === createHash('sha256').update(candidate).digest('hex').slice(0, 16));
      if (value.version !== 1 || !key) throw new Error();
      const iv = Buffer.from(value.iv, 'base64');
      const tag = Buffer.from(value.tag, 'base64');
      if (iv.length !== 12 || tag.length !== 16) throw new Error();
      const cipher = createDecipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from('korus.smtp.v1'));
      cipher.setAuthTag(tag);
      const data: unknown = JSON.parse(Buffer.concat([cipher.update(Buffer.from(value.data, 'base64')), cipher.final()]).toString('utf8'));
      const fields = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'];
      if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length !== fields.length ||
        fields.some((field) => typeof (data as Record<string, unknown>)[field] !== 'string')) throw new Error();
      return data as SmtpCredentials;
    } catch {
      throw new ApplicationError('INTERNAL', 'Configuração SMTP indisponível.');
    }
  }
}
