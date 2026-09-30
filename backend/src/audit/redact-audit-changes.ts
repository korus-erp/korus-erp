import { ApplicationError } from '../common/errors/application-error.js';
import type { AuditValue } from './audit.repository.js';

const secretSegments = new Set([
  'senha',
  'senhas',
  'password',
  'passwords',
  'passwd',
  'passwds',
  'token',
  'tokens',
  'cookie',
  'cookies',
  'hash',
  'hashes',
  'secret',
  'secrets',
  'segredo',
  'segredos',
  'key',
  'keys',
  'chave',
  'chaves',
  'otp',
  'otps',
  'pin',
  'pins',
  'passphrase',
  'passphrases',
  'totp',
  'totps',
  'hotp',
  'hotps',
]);

const secretFieldNames = new Set([
  'session',
  'sessions',
  'sessao',
  'sessoes',
  'sessionid',
  'sessionids',
  'sessaoid',
  'sessaoids',
  'credential',
  'credentials',
  'credencial',
  'credenciais',
  'authorization',
  'authorizations',
  'autorizacao',
  'autorizacoes',
  'authorizationheader',
  'authorizationheaders',
  'autorizacaoheader',
  'autorizacaoheaders',
  'apikey',
  'privatekey',
  'accesskey',
  'clientkey',
  'signingkey',
  'chaveapi',
  'chaveprivada',
  'chaveacesso',
  'recoverycode',
  'recoverycodes',
  'codigorecuperacao',
  'codigosrecuperacao',
  'mfacode',
  'mfacodes',
]);

function normalizedFieldNameParts(field: string): {
  compact: string;
  segments: string[];
} {
  const segments = field
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);

  return { compact: segments.join(''), segments };
}

function isSecretField(field: string): boolean {
  const { compact, segments } = normalizedFieldNameParts(field);
  return (
    secretFieldNames.has(compact) ||
    segments.some((segment) => secretSegments.has(segment))
  );
}

/** Defense in depth after the caller's explicit projection of relevant fields. */
export function redactAuditChanges(value: AuditValue, depth = 0): AuditValue {
  if (depth > 30) {
    throw new ApplicationError('INTERNAL', 'Estrutura de auditoria inválida.');
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactAuditChanges(item, depth + 1));
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !isSecretField(key))
        .map(([key, item]) => [key, redactAuditChanges(item, depth + 1)]),
    );
  }
  return value;
}
