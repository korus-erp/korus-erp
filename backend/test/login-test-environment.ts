import { randomBytes } from 'node:crypto';

// Test runner only; production has no generated/default secrets or bypass flag.
process.env.LOGIN_RATE_LIMIT_HMAC_SECRET ??= randomBytes(32).toString('hex');
process.env.BFF_PROXY_SECRET ??= randomBytes(32).toString('hex');
