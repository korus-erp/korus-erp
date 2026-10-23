import { relayAdministradorDetail } from "@/features/super-admin/administradores/services/administradores-relay";

export async function GET(request: Request, { params }: {
  params: Promise<{ id: string; usuarioId: string }>;
}) {
  const { id, usuarioId } = await params;
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayAdministradorDetail(request, id, usuarioId, backendUrl);
}
