import { isIP } from "node:net";
import { timingSafeEqual } from "node:crypto";

const LOCAL_DEV_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const HOSTED_RUNTIME_ENV_KEYS = [
  "VERCEL",
  "VERCEL_ENV",
  "AWS_EXECUTION_ENV",
  "AWS_LAMBDA_FUNCTION_NAME",
  "ECS_CONTAINER_METADATA_URI",
  "ECS_CONTAINER_METADATA_URI_V4",
  "KUBERNETES_SERVICE_HOST",
] as const;

export type LoginProxyFailureReason =
  | "invalid_rate_limit_flag"
  | "unauthorized_local_rate_limit_disable"
  | "missing_or_invalid_bff_secret"
  | "unverified_client_ip_origin";

export type LoginProxyResolution =
  | { readonly ok: true; readonly headers: Record<string, string> }
  | { readonly ok: false; readonly reason: LoginProxyFailureReason };

export function canonicalLoginIp(value: string | null): string | undefined {
  if (!value || value !== value.trim() || value.includes("%")) return;
  if (isIP(value) === 4) return value;
  if (isIP(value) !== 6) return;
  const ip = new URL(`http://[${value}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(ip);
  if (!mapped) return ip;
  const high = parseInt(mapped[1], 16), low = parseInt(mapped[2], 16);
  return `${high >>> 8}.${high & 255}.${low >>> 8}.${low & 255}`;
}

export function isLocalHttpOrigin(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "http:" &&
      parsed.origin === value &&
      !parsed.username &&
      !parsed.password &&
      LOCAL_DEV_HOSTNAMES.has(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export function isIsolatedLocalLoginEnvironment(
  requestOrigin: string,
  backendOrigin: string,
  env: Readonly<Record<string, string | undefined>>,
): boolean {
  if (![undefined, "development", "test"].includes(env.NODE_ENV)) return false;
  if (HOSTED_RUNTIME_ENV_KEYS.some((key) => Boolean(env[key]?.trim()))) return false;
  if (Boolean(env.BFF_IP_SOURCE?.trim())) return false;
  if (![undefined, "", "false"].includes(env.BFF_IP_TOPOLOGY_VERIFIED)) return false;
  if (Boolean(env.AUTH_TRUSTED_PROXIES?.trim())) return false;
  if (env.AUTH_COOKIE_SECURE === "true") return false;
  if (!isLocalHttpOrigin(requestOrigin)) return false;
  if (!isLocalHttpOrigin(backendOrigin)) return false;
  const publicBackendUrl = env.KORUS_PUBLIC_BACKEND_URL?.trim();
  if (publicBackendUrl && !isLocalHttpOrigin(publicBackendUrl)) return false;
  const trustedOrigins = (env.AUTH_TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return trustedOrigins.length > 0 && trustedOrigins.every(isLocalHttpOrigin);
}

// Only the server relay imports this module. Never exported through next.config.env.
export function loginProxyHeaders(request: Request, env: Readonly<Record<string, string | undefined>>): Record<string, string> | undefined {
  const secret = env.BFF_PROXY_SECRET;
  if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) return;
  let source: string | null = null;
  if (env.BFF_IP_SOURCE === "vercel" && env.VERCEL === "1" && env.BFF_IP_TOPOLOGY_VERIFIED === "true") {
    // Vercel overwrites this header by default. The operator must first verify
    // this project's ingress (including Enterprise Trusted Proxy exceptions).
    source = request.headers.get("x-forwarded-for");
  } else if (env.BFF_IP_SOURCE === "local-proxy" && env.NODE_ENV !== "production") {
    // A local reverse proxy overwrites both headers and protects its listener.
    // A bare Next dev request cannot supply its own unauthenticated IP.
    const auth = request.headers.get("x-korus-local-secret");
    const validFormat = /^[a-fA-F0-9]{64}$/.test(auth ?? "");
    const supplied = validFormat ? Buffer.from(auth!, "hex") : Buffer.alloc(32);
    if (!timingSafeEqual(supplied, Buffer.from(secret, "hex")) || !validFormat) return;
    source = request.headers.get("x-korus-local-ip");
  }
  const ip = canonicalLoginIp(source);
  if (!ip) return;
  return { "X-Korus-Bff": "1", "X-Korus-Bff-Secret": secret, "X-Korus-Client-Ip": ip };
}

export function resolveLoginProxy(
  request: Request,
  requestOrigin: string,
  backendOrigin: string,
  env: Readonly<Record<string, string | undefined>>,
): LoginProxyResolution {
  if (
    env.LOGIN_RATE_LIMIT_ENABLED !== undefined &&
    env.LOGIN_RATE_LIMIT_ENABLED !== "true" &&
    env.LOGIN_RATE_LIMIT_ENABLED !== "false"
  ) {
    return { ok: false, reason: "invalid_rate_limit_flag" };
  }
  if (env.LOGIN_RATE_LIMIT_ENABLED === "false") {
    if (!isIsolatedLocalLoginEnvironment(requestOrigin, backendOrigin, env)) {
      return { ok: false, reason: "unauthorized_local_rate_limit_disable" };
    }
    return { ok: true, headers: {} };
  }
  const secret = env.BFF_PROXY_SECRET;
  if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) {
    return { ok: false, reason: "missing_or_invalid_bff_secret" };
  }
  const headers = loginProxyHeaders(request, env);
  if (!headers) {
    return { ok: false, reason: "unverified_client_ip_origin" };
  }
  return { ok: true, headers };
}
