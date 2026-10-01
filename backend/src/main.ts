import { loadLocalEnv } from './config/load-local-env.js';

loadLocalEnv(new URL('../../.env', import.meta.url), [
  'PORT',
  'DATABASE_URL',
  'AUTH_TRUSTED_ORIGINS',
  'AUTH_COOKIE_SECURE',
]);

const { bootstrap } = await import('./bootstrap.js');
await bootstrap();
