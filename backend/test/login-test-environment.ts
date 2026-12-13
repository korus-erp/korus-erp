import { randomBytes } from 'node:crypto';

// Test runner only; security suites always run with rate limiting enabled by default.
delete process.env.LOGIN_RATE_LIMIT_ENABLED;
process.env.LOGIN_RATE_LIMIT_HMAC_SECRET ??= randomBytes(32).toString('hex');
process.env.BFF_PROXY_SECRET ??= randomBytes(32).toString('hex');
