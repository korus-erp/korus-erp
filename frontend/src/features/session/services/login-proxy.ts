import { isIP } from "node:net";
import { timingSafeEqual } from "node:crypto";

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
