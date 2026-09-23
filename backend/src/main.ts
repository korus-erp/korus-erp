import { loadLocalEnv } from './config/load-local-env.js';

loadLocalEnv(new URL('../.env', import.meta.url), ['PORT', 'DATABASE_URL']);

const { bootstrap } = await import('./bootstrap.js');
await bootstrap();
