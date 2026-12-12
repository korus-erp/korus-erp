import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { loadLocalEnv } from './config/load-local-env.js';
import { LoginRateLimitConfig } from './auth/login-rate-limit.config.js';

const values = {
  LOGIN_RATE_LIMIT_HMAC_SECRET: randomBytes(32).toString('hex'),
  BFF_PROXY_SECRET: randomBytes(32).toString('hex'),
  AUTH_TRUSTED_PROXIES: '127.0.0.1',
  LOGIN_RATE_LIMIT_IP_ATTEMPTS: '61',
  LOGIN_RATE_LIMIT_IP_WINDOW_SECONDS: '301',
  LOGIN_RATE_LIMIT_ACCOUNT_ATTEMPTS: '11',
  LOGIN_RATE_LIMIT_ACCOUNT_WINDOW_SECONDS: '901',
  LOGIN_RATE_LIMIT_PAIR_ATTEMPTS: '6',
  LOGIN_RATE_LIMIT_PAIR_WINDOW_SECONDS: '302',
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
  function file(overrides: Partial<typeof values> = {}) {
    writeFileSync(
      join(directory, '.env'),
      Object.entries({ ...values, ...overrides })
        .map(([key, value]) => `${key}=${value}`)
        .join('\n'),
    );
  }
  it('carrega os nove parâmetros do arquivo antes de iniciar', async () => {
    file();
    await import('./main.js');
    expect(configured?.limits).toEqual([61, 11, 6]);
    expect(configured?.windows).toEqual([301, 901, 302]);
    expect(configured?.trustedProxies).toEqual(['127.0.0.1']);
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
});
