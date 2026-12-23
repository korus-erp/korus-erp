import type { NextConfig } from "next";

import { loadCentralEnv } from "./src/config/load-central-env";
import { developmentHostnames } from "./src/config/development-origins";

loadCentralEnv(new URL("../.env", import.meta.url), [
  "KORUS_BACKEND_URL",
  "OS_ATTACHMENTS_ENABLED",
  "KORUS_PUBLIC_BACKEND_URL",
  "AUTH_TRUSTED_ORIGINS",
  "AUTH_COOKIE_SECURE",
  "AUTH_TRUSTED_PROXIES",
  "LOGIN_RATE_LIMIT_ENABLED",
  "BFF_PROXY_SECRET",
  "BFF_IP_SOURCE",
  "BFF_IP_TOPOLOGY_VERIFIED",
]);

const nextConfig: NextConfig = {
  experimental: {
    // Work around CLI output parsing under Node 25 while retaining Next's
    // full TypeScript validation through the installed TypeScript 5 API.
    useTypeScriptCli: false,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      ...["/api/:path*", "/app/:path*", "/admin/:path*", "/login", "/ativar",
        "/recuperar-senha", "/nova-senha", "/proposta-os"].map(source => ({
        source,
        headers: [{ key: "Cache-Control", value: "no-store" }],
      })),
      {
        source: "/documentos/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store, no-cache, must-revalidate, proxy-revalidate" },
          { key: "Pragma", value: "no-cache" },
          { key: "Expires", value: "0" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
    ];
  },
  allowedDevOrigins: developmentHostnames(process.env.AUTH_TRUSTED_ORIGINS),
};

export default nextConfig;
