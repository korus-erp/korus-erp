import { Injectable } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { LoginRateLimitConfig } from './login-rate-limit.config.js';
import { LoginRateLimitRepository } from './login-rate-limit.repository.js';
import { LoginTelemetry } from './login-telemetry.js';
import { canonicalIp } from './login-ip.js';
import {
  LoginLimitedException,
  LoginUnavailableException,
} from '../common/errors/login-error.js';

export function loginKeys(secret: Buffer, email: string, ip: string): string[] {
  if (secret.length !== 32) {
    throw new Error('Segredo HMAC do rate limit indisponível.');
  }
  // JSON arrays provide unambiguous component boundaries and separate namespaces.
  return [
    ['ip', ip],
    ['account', email.trim()],
    ['pair', ip, email.trim()],
  ].map((parts) =>
    createHmac('sha256', secret)
      .update(JSON.stringify(['korus.login.v1', ...parts]))
      .digest('hex'),
  );
}

@Injectable()
export class LoginRateLimitService {
  constructor(
    private readonly config: LoginRateLimitConfig,
    private readonly repository: LoginRateLimitRepository,
    private readonly telemetry: LoginTelemetry,
  ) {}
  async admit(email: string, ip: string | null): Promise<string | null> {
    if (!this.config.enabled) return null;
    const canonical = canonicalIp(ip ?? undefined);
    if (!canonical) throw new LoginUnavailableException();
    const start = performance.now();
    try {
      const result = await this.repository.admit(
        loginKeys(this.config.hmacSecret, email, canonical),
        this.config.limits,
        this.config.windows,
      );
      if (!result.receipt) {
        this.telemetry.record('limited');
        throw new LoginLimitedException(result.retryAfter);
      }
      this.telemetry.record('admitted');
      return result.receipt;
    } catch (error) {
      if (error instanceof LoginLimitedException) throw error;
      throw new LoginUnavailableException();
    } finally {
      this.telemetry.record('latency', performance.now() - start);
    }
  }
}
