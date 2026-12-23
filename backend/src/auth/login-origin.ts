import { ForbiddenException, Injectable } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { LoginRateLimitConfig } from './login-rate-limit.config.js';
import { LoginUnavailableException } from '../common/errors/login-error.js';
import { canonicalIp } from './login-ip.js';

@Injectable()
export class LoginOrigin {
  constructor(private readonly config: LoginRateLimitConfig) {}

  resolveForAttempt(request: FastifyRequest): string {
    const ip = this.resolve(request) ?? canonicalIp(request.socket.remoteAddress);
    if (!ip) throw new LoginUnavailableException();
    return ip;
  }

  resolve(
    request: Pick<FastifyRequest, 'headers' | 'raw' | 'socket' | 'protocol'>,
  ): string | null {
    const single = (name: string) => {
      const value = request.headers[name];
      const occurrences = request.raw.rawHeaders.filter(
        (_, i) =>
          i % 2 === 0 && request.raw.rawHeaders[i]!.toLowerCase() === name,
      ).length;
      return typeof value === 'string' && occurrences <= 1 ? value : undefined;
    };
    const claimsBff = [
      'x-korus-bff',
      'x-korus-bff-secret',
      'x-korus-client-ip',
    ].some((name) => request.headers[name] !== undefined);
    if (!this.config.enabled) {
      if (claimsBff) throw new ForbiddenException();
      const peer = canonicalIp(request.socket.remoteAddress);
      if (peer !== '127.0.0.1' && peer !== '::1')
        throw new LoginUnavailableException();
      return null;
    }
    if (claimsBff) {
      const secret = single('x-korus-bff-secret');
      const validFormat = /^[a-fA-F0-9]{64}$/.test(secret ?? '');
      const supplied = validFormat
        ? Buffer.from(secret!, 'hex')
        : Buffer.alloc(32);
      if (
        !timingSafeEqual(supplied, this.config.bffSecret) ||
        !validFormat ||
        single('x-korus-bff') !== '1'
      )
        throw new ForbiddenException();
      const peer = canonicalIp(request.socket.remoteAddress);
      if (
        this.config.production &&
        (!this.config.trustedProxies.includes(peer ?? '') ||
          request.protocol !== 'https')
      )
        throw new LoginUnavailableException();
      const ip = canonicalIp(single('x-korus-client-ip'));
      if (!ip) throw new LoginUnavailableException();
      return ip;
    }
    const peer = canonicalIp(request.socket.remoteAddress);
    if (!peer) throw new LoginUnavailableException();
    if (this.config.trustedProxies.includes(peer)) {
      const ip = canonicalIp(single('x-korus-ingress-ip'));
      if (!ip) throw new LoginUnavailableException();
      return ip;
    }
    if (this.config.production) throw new LoginUnavailableException();
    // A direct development/test connection has a real peer. Arbitrary forwarding
    // headers never replace it. Production requires the configured ingress.
    return peer;
  }
}
