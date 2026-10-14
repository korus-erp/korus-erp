import { relayEmpresas } from "@/features/super-admin/empresas/services/empresas-relay";
import { relayCreateEmpresa } from "@/features/super-admin/empresas/services/empresa-cadastro-relay";

export async function GET(request: Request): Promise<Response> {
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayEmpresas(request, backendUrl);
}

export async function POST(request: Request): Promise<Response> {
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayCreateEmpresa(request, backendUrl);
}
