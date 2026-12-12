import { canonicalIp } from './login-ip.js';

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
    throw new Error(`${name} deve ser um inteiro positivo até ${max}.`);
  return Number(raw);
}

export class LoginRateLimitConfig {
  readonly hmacSecret: Buffer;
  readonly bffSecret: Buffer;
  readonly limits: number[];
  readonly windows: number[];
  readonly trustedProxies: string[];
  readonly production: boolean;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    for (const name of ['LOGIN_RATE_LIMIT_HMAC_SECRET', 'BFF_PROXY_SECRET']) {
      if (!/^[0-9a-fA-F]{64}$/.test(env[name] ?? ''))
        throw new Error(`${name} exige 32 bytes aleatórios em hexadecimal.`);
    }
    this.hmacSecret = Buffer.from(env.LOGIN_RATE_LIMIT_HMAC_SECRET!, 'hex');
    this.bffSecret = Buffer.from(env.BFF_PROXY_SECRET!, 'hex');
    if (this.hmacSecret.equals(this.bffSecret))
      throw new Error(
        'Os segredos de rate limit e BFF devem ser independentes.',
      );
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
          throw new Error(
            'AUTH_TRUSTED_PROXIES exige IPs explícitos, sem redes ou curingas.',
          );
        return ip;
      });
    this.production = env.NODE_ENV === 'production';
    if (this.production && !this.trustedProxies.length)
      throw new Error('Produção exige AUTH_TRUSTED_PROXIES explícitos.');
  }

  readonly trustProxy = (address: string, hop: number) =>
    hop === 0 && this.trustedProxies.includes(canonicalIp(address) ?? '');
}
