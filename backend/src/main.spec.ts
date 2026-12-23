import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { loadLocalEnv } from './config/load-local-env.js';
import { LoginRateLimitConfig } from './auth/login-rate-limit.config.js';

const values = {
  DATABASE_URL: 'postgresql://korus_runtime:dev-pass@localhost:5432/korus_dev',
  VENDAS_EXPIRACAO_DATABASE_URL: 'postgresql://korus_vendas_expiracao_login:dev-pass@localhost:5432/korus_dev',
  KORUS_BACKEND_URL: 'http://127.0.0.1:3333',
  KORUS_PUBLIC_BACKEND_URL: 'http://127.0.0.1:3333',
  AUTH_TRUSTED_ORIGINS: 'https://app.korus.test',
  AUTH_COOKIE_SECURE: 'true',
  LOGIN_RATE_LIMIT_ENABLED: 'true',
  LOGIN_RATE_LIMIT_HMAC_SECRET: randomBytes(32).toString('hex'),
  BFF_PROXY_SECRET: randomBytes(32).toString('hex'),
  AUTH_TRUSTED_PROXIES: '127.0.0.1',
  BFF_IP_SOURCE: '',
  BFF_IP_TOPOLOGY_VERIFIED: 'false',
  LOGIN_RATE_LIMIT_IP_ATTEMPTS: '61',
  LOGIN_RATE_LIMIT_IP_WINDOW_SECONDS: '301',
  LOGIN_RATE_LIMIT_ACCOUNT_ATTEMPTS: '11',
  LOGIN_RATE_LIMIT_ACCOUNT_WINDOW_SECONDS: '901',
  LOGIN_RATE_LIMIT_PAIR_ATTEMPTS: '6',
  LOGIN_RATE_LIMIT_PAIR_WINDOW_SECONDS: '302',
};

const whiteLabelR2 = {
  WHITE_LABEL_R2_ENDPOINT: 'https://00000000000000000000000000000000.r2.cloudflarestorage.com',
  WHITE_LABEL_R2_BUCKET: 'white-label-teste',
  WHITE_LABEL_R2_ACCESS_KEY_ID: 'chave-sintetica-white-label',
  WHITE_LABEL_R2_SECRET_ACCESS_KEY: 'segredo-sintetico-white-label',
};

describe('entrada do backend com .env central isolado', () => {
  let directory: string;
  let configured: LoginRateLimitConfig | undefined;
  beforeEach(() => {
    vi.resetModules();
    configured = undefined;
    directory = mkdtempSync(join(tmpdir(), 'korus-login-env-'));
    // Deliberately remove even the values injected by login-test-environment.
    for (const key of Object.keys(values)) vi.stubEnv(key, undefined);
    vi.stubEnv('NODE_ENV', 'production');
    vi.doMock('./config/load-local-env.js', () => ({
      loadLocalEnv: (path: URL, keys: readonly string[]) => {
        expect(path.pathname.replaceAll('\\', '/')).toMatch(/\/\.env$/);
        loadLocalEnv(pathToFileURL(join(directory, '.env')), keys);
      },
    }));
    // Exercise main's real load-before-bootstrap sequence without sockets/DB.
    vi.doMock('./bootstrap.js', () => ({
      bootstrap: async () => {
        configured = new LoginRateLimitConfig();
      },
    }));
  });
  afterEach(() => {
    vi.doUnmock('./config/load-local-env.js');
    vi.doUnmock('./bootstrap.js');
    vi.unstubAllEnvs();
    rmSync(directory, { recursive: true, force: true });
  });
  function file(overrides: Partial<typeof values & typeof whiteLabelR2> = {}) {
    writeFileSync(
      join(directory, '.env'),
      Object.entries({ ...values, ...overrides })
        .map(([key, value]) => `${key}=${value}`)
        .join('\n'),
    );
  }
  it('carrega o R2 de White-label do .env central', async () => {
    for (const key of Object.keys(whiteLabelR2)) vi.stubEnv(key, undefined);
    file(whiteLabelR2);

    await import('./main.js');

    expect(configured).toBeDefined();
    for (const [key, value] of Object.entries(whiteLabelR2)) {
      expect(process.env[key], key).toBe(value);
    }
  });
  it('carrega os nove parâmetros do arquivo antes de iniciar', async () => {
    file();
    await import('./main.js');
    expect(configured?.limits).toEqual([61, 11, 6]);
    expect(configured?.windows).toEqual([301, 901, 302]);
    expect(configured?.trustedProxies).toEqual(['127.0.0.1']);
    expect(process.env.VENDAS_EXPIRACAO_DATABASE_URL).toBe(values.VENDAS_EXPIRACAO_DATABASE_URL);
    expect(
      configured?.hmacSecret.equals(
        Buffer.from(values.LOGIN_RATE_LIMIT_HMAC_SECRET, 'hex'),
      ),
    ).toBe(true);
    expect(
      configured?.bffSecret.equals(Buffer.from(values.BFF_PROXY_SECRET, 'hex')),
    ).toBe(true);
  });
  it('preserva precedência dos nove parâmetros presentes no processo', async () => {
    file({ LOGIN_RATE_LIMIT_HMAC_SECRET: '', BFF_PROXY_SECRET: '' });
    for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
    vi.stubEnv('LOGIN_RATE_LIMIT_IP_ATTEMPTS', '62');
    vi.stubEnv('AUTH_TRUSTED_PROXIES', '::1');
    await import('./main.js');
    expect(configured?.limits).toEqual([62, 11, 6]);
    expect(configured?.trustedProxies).toEqual(['::1']);
  });
  it.each(['ausente', 'segredo inválido', 'limite inválido', 'proxy inválido'])(
    'não inicia com configuração %s, sem defaults de segredo',
    async (kind) => {
      if (kind === 'segredo inválido') file({ BFF_PROXY_SECRET: 'inválido' });
      if (kind === 'limite inválido')
        file({ LOGIN_RATE_LIMIT_PAIR_ATTEMPTS: '0' });
      if (kind === 'proxy inválido') file({ AUTH_TRUSTED_PROXIES: '*' });
      await expect(import('./main.js')).rejects.toThrow();
      expect(configured).toBeUndefined();
    },
  );
  it('inicia em desenvolvimento local isolado com LOGIN_RATE_LIMIT_ENABLED=false sem segredos nem proxy', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    file({
      LOGIN_RATE_LIMIT_ENABLED: 'false',
      LOGIN_RATE_LIMIT_HMAC_SECRET: '',
      BFF_PROXY_SECRET: '',
      AUTH_TRUSTED_PROXIES: '',
      AUTH_COOKIE_SECURE: 'false',
      AUTH_TRUSTED_ORIGINS: 'http://localhost:3000',
    });
    await import('./main.js');
    expect(configured?.enabled).toBe(false);
    expect(configured?.hmacSecret.length).toBe(0);
    expect(configured?.bffSecret.length).toBe(0);
  });
  it.each([
    ['produção', 'production', {}],
    [
      'banco produtivo mesmo com NODE_ENV=development',
      'development',
      {
        DATABASE_URL:
          'postgresql://korus_runtime:dev-pass@localhost:5432/korus_prod',
      },
    ],
    [
      'host remoto de banco mesmo com NODE_ENV=development',
      'development',
      {
        DATABASE_URL:
          'postgresql://korus_runtime:dev-pass@postgres:5432/korus_dev',
      },
    ],
    [
      'origem HTTPS compartilhada mesmo com NODE_ENV=development',
      'development',
      { AUTH_TRUSTED_ORIGINS: 'https://homolog.korus.test' },
    ],
    [
      'BFF_IP_SOURCE configurado mesmo com NODE_ENV=development',
      'development',
      { BFF_IP_SOURCE: 'vercel' },
    ],
  ])(
    'rejeita LOGIN_RATE_LIMIT_ENABLED=false em %s',
    async (_, nodeEnv, overrides) => {
      vi.stubEnv('NODE_ENV', nodeEnv);
      file({
        LOGIN_RATE_LIMIT_ENABLED: 'false',
        LOGIN_RATE_LIMIT_HMAC_SECRET: '',
        BFF_PROXY_SECRET: '',
        AUTH_TRUSTED_PROXIES: '',
        AUTH_COOKIE_SECURE: 'false',
        AUTH_TRUSTED_ORIGINS: 'http://localhost:3000',
        ...overrides,
      });
      await expect(import('./main.js')).rejects.toThrow();
      expect(configured).toBeUndefined();
    },
  );
});
