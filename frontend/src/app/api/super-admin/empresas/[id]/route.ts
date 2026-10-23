import { relayEditEmpresa, relayGetEmpresa } from "@/features/super-admin/empresas/services/empresa-cadastro-relay";

function backendUrl() {
  return process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return relayGetEmpresa(request, id, backendUrl());
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return relayEditEmpresa(request, id, backendUrl());
}
