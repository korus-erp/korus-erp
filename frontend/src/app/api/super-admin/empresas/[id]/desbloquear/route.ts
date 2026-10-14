import { relayEmpresaStatus } from "@/features/super-admin/empresas/services/empresa-status-relay";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayEmpresaStatus(request, id, "desbloquear", backendUrl);
}
