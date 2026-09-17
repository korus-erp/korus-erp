import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Work around CLI output parsing under Node 25 while retaining Next's
    // full TypeScript validation through the installed TypeScript 5 API.
    useTypeScriptCli: false,
  },
};

export default nextConfig;
