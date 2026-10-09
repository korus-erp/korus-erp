import type { NextConfig } from "next";

import { loadCentralEnv } from "./src/config/load-central-env";

loadCentralEnv(new URL("../.env", import.meta.url), [
  "KORUS_BACKEND_URL",
  "KORUS_PUBLIC_BACKEND_URL",
]);

const nextConfig: NextConfig = {
  experimental: {
    // Work around CLI output parsing under Node 25 while retaining Next's
    // full TypeScript validation through the installed TypeScript 5 API.
    useTypeScriptCli: false,
  },
};

export default nextConfig;
