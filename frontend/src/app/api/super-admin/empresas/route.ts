import { relayEmpresas } from "@/features/super-admin/empresas/services/empresas-relay";

export async function GET(request: Request): Promise<Response> {
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayEmpresas(request, backendUrl);
}
