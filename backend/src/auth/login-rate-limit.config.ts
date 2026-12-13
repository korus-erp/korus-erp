import { StartupConfigurationError } from '../config/startup-configuration.error.js';
import { canonicalIp } from './login-ip.js';

const LOCAL_DEV_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const HOSTED_RUNTIME_ENV_KEYS = [
  'VERCEL',
  'VERCEL_ENV',
  'AWS_EXECUTION_ENV',
  'AWS_LAMBDA_FUNCTION_NAME',
  'ECS_CONTAINER_METADATA_URI',
  'ECS_CONTAINER_METADATA_URI_V4',
  'KUBERNETES_SERVICE_HOST',
] as const;

function integer(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  max: number,
) {
  const raw = env[name] ?? String(fallback);
  if (
    !/^[1-9][0-9]*$/.test(raw) ||
    !Number.isSafeInteger(Number(raw)) ||
    Number(raw) > max
  )
    throw new StartupConfigurationError(
      `${name} inválida: informe um inteiro positivo até ${max}.`,
    );
  return Number(raw);
}

function isLocalHttpOrigin(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === 'http:' &&
      parsed.origin === value &&
      !parsed.username &&
      !parsed.password &&
      LOCAL_DEV_HOSTNAMES.has(parsed.hostname)
    );
  } catch {
    return false;
  }
}

function isLocalHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === 'http:' &&
      !parsed.username &&
      !parsed.password &&
      LOCAL_DEV_HOSTNAMES.has(parsed.hostname)
    );
  } catch {
    return false;
  }
}

function isLocalDevelopmentDatabaseUrl(
  value: string | undefined,
  expectedUser: string,
): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return (
      ['postgres:', 'postgresql:'].includes(parsed.protocol) &&
      LOCAL_DEV_HOSTNAMES.has(parsed.hostname) &&
      parsed.username === expectedUser &&
      Boolean(parsed.password) &&
      /^\/korus_(?:dev|test(?:_[a-z0-9_]+)?)$/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

export class LoginRateLimitConfig {
  readonly enabled: boolean;
  readonly hmacSecret: Buffer;
  readonly bffSecret: Buffer;
  readonly limits: number[];
  readonly windows: number[];
  readonly trustedProxies: string[];
  readonly production: boolean;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    if (
      env.LOGIN_RATE_LIMIT_ENABLED !== undefined &&
      !['true', 'false'].includes(env.LOGIN_RATE_LIMIT_ENABLED)
    ) {
      throw new StartupConfigurationError(
        'LOGIN_RATE_LIMIT_ENABLED inválida: informe true ou false.',
      );
    }
    this.enabled = env.LOGIN_RATE_LIMIT_ENABLED !== 'false';
    this.production = env.NODE_ENV === 'production';
    this.limits = [
      integer(env, 'LOGIN_RATE_LIMIT_IP_ATTEMPTS', 60, 100_000),
      integer(env, 'LOGIN_RATE_LIMIT_ACCOUNT_ATTEMPTS', 10, 100_000),
      integer(env, 'LOGIN_RATE_LIMIT_PAIR_ATTEMPTS', 5, 100_000),
    ];
    this.windows = [
      integer(env, 'LOGIN_RATE_LIMIT_IP_WINDOW_SECONDS', 300, 86_400),
      integer(env, 'LOGIN_RATE_LIMIT_ACCOUNT_WINDOW_SECONDS', 900, 86_400),
      integer(env, 'LOGIN_RATE_LIMIT_PAIR_WINDOW_SECONDS', 300, 86_400),
    ];
    this.trustedProxies = (env.AUTH_TRUSTED_PROXIES ?? '')
      .split(',')
      .filter(Boolean)
      .map((value) => {
        const ip = canonicalIp(value.trim());
        if (!ip)
          throw new StartupConfigurationError(
            'AUTH_TRUSTED_PROXIES inválida: informe IPs explícitos, sem redes ou curingas.',
          );
        return ip;
      });

    if (!this.enabled) {
      this.validateIsolatedLocalDevelopment(env);
      this.hmacSecret = Buffer.alloc(0);
      this.bffSecret = Buffer.alloc(0);
      return;
    }

    for (const name of [
      'LOGIN_RATE_LIMIT_HMAC_SECRET',
      'BFF_PROXY_SECRET',
    ] as const) {
      const raw = env[name];
      if (!raw) {
        throw new StartupConfigurationError(
          `${name} ausente: defina 32 bytes aleatórios em 64 caracteres hexadecimais.`,
        );
      }
      if (!/^[0-9a-fA-F]{64}$/.test(raw)) {
        throw new StartupConfigurationError(
          `${name} inválida: informe 32 bytes aleatórios em 64 caracteres hexadecimais.`,
        );
      }
    }
    this.hmacSecret = Buffer.from(env.LOGIN_RATE_LIMIT_HMAC_SECRET!, 'hex');
    this.bffSecret = Buffer.from(env.BFF_PROXY_SECRET!, 'hex');
    if (this.hmacSecret.equals(this.bffSecret))
      throw new StartupConfigurationError(
        'BFF_PROXY_SECRET inválida: os segredos LOGIN_RATE_LIMIT_HMAC_SECRET e BFF_PROXY_SECRET devem ser independentes.',
      );
    if (this.production && !this.trustedProxies.length)
      throw new StartupConfigurationError(
        'AUTH_TRUSTED_PROXIES ausente: produção exige IPs explícitos dos proxies de ingresso.',
      );
  }

  private validateIsolatedLocalDevelopment(env: NodeJS.ProcessEnv): void {
    if (
      ![undefined, 'development', 'test'].includes(env.NODE_ENV) ||
      HOSTED_RUNTIME_ENV_KEYS.some((key) => Boolean(env[key]?.trim()))
    ) {
      throw new StartupConfigurationError(
        'LOGIN_RATE_LIMIT_ENABLED=false não é permitido fora de desenvolvimento local isolado.',
      );
    }
    if (
      this.trustedProxies.length > 0 ||
      env.AUTH_COOKIE_SECURE === 'true' ||
      Boolean(env.BFF_IP_SOURCE?.trim()) ||
      ![undefined, '', 'false'].includes(env.BFF_IP_TOPOLOGY_VERIFIED)
    ) {
      throw new StartupConfigurationError(
        'LOGIN_RATE_LIMIT_ENABLED=false não é permitido com configurações de proxy, ingresso externo ou cookies HTTPS (AUTH_TRUSTED_PROXIES, BFF_IP_SOURCE, BFF_IP_TOPOLOGY_VERIFIED ou AUTH_COOKIE_SECURE).',
      );
    }
    if (!env.DATABASE_URL) {
      throw new StartupConfigurationError(
        'DATABASE_URL ausente: defina o banco local de desenvolvimento para usar LOGIN_RATE_LIMIT_ENABLED=false.',
      );
    }
    if (
      !isLocalDevelopmentDatabaseUrl(env.DATABASE_URL, 'korus_runtime') ||
      (Boolean(env.MIGRATION_DATABASE_URL?.trim()) &&
        !isLocalDevelopmentDatabaseUrl(
          env.MIGRATION_DATABASE_URL,
          'korus_migrator',
        ))
    ) {
      throw new StartupConfigurationError(
        'LOGIN_RATE_LIMIT_ENABLED=false exige DATABASE_URL apontando para banco local de desenvolvimento (localhost, 127.0.0.1 ou [::1], banco korus_dev com korus_runtime).',
      );
    }
    const origins = (env.AUTH_TRUSTED_ORIGINS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    if (!origins.length) {
      throw new StartupConfigurationError(
        'AUTH_TRUSTED_ORIGINS ausente: defina a origem HTTP local do frontend (ex.: http://localhost:3000).',
      );
    }
    if (!origins.every(isLocalHttpOrigin)) {
      throw new StartupConfigurationError(
        'LOGIN_RATE_LIMIT_ENABLED=false exige AUTH_TRUSTED_ORIGINS restrita a origens HTTP locais (localhost, 127.0.0.1 ou [::1]).',
      );
    }
    for (const key of [
      'KORUS_BACKEND_URL',
      'KORUS_PUBLIC_BACKEND_URL',
    ] as const) {
      const value = env[key]?.trim();
      if (value && !isLocalHttpOrigin(value)) {
        throw new StartupConfigurationError(
          `LOGIN_RATE_LIMIT_ENABLED=false exige ${key} restrita a origem HTTP local (localhost, 127.0.0.1 ou [::1]).`,
        );
      }
    }
    const activationUrl = env.CONVITE_ACTIVATION_URL?.trim();
    if (activationUrl && !isLocalHttpUrl(activationUrl)) {
      throw new StartupConfigurationError(
        'LOGIN_RATE_LIMIT_ENABLED=false exige CONVITE_ACTIVATION_URL restrita a URL HTTP local (localhost, 127.0.0.1 ou [::1]).',
      );
    }
  }

  readonly trustProxy = (address: string, hop: number) =>
    hop === 0 && this.trustedProxies.includes(canonicalIp(address) ?? '');
}
