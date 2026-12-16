import { loadLocalEnv } from './config/load-local-env.js';

loadLocalEnv(new URL('../../.env', import.meta.url), [
  'PORT',
  'OS_ATTACHMENTS_ENABLED',
  'OS_STORAGE_ENDPOINT',
  'OS_STORAGE_BUCKET',
  'OS_STORAGE_NAMESPACE',
  'OS_STORAGE_REGION',
  'OS_STORAGE_ACCESS_KEY_ID',
  'OS_STORAGE_SECRET_ACCESS_KEY',
  'DATABASE_URL',
  'AUTH_TRUSTED_ORIGINS',
  'AUTH_COOKIE_SECURE',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'SMTP_FROM',
  'SMTP_ENCRYPTION_KEY',
  'SMTP_ENCRYPTION_PREVIOUS_KEY',
  'CONVITE_ACTIVATION_URL',
]);

const { bootstrap } = await import('./bootstrap.js');
await bootstrap();
