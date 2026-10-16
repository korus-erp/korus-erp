import { relaySolicitarConvite } from "@/features/super-admin/administradores/services/administradores-actions-relay";

export async function POST(request: Request, { params }: { params: Promise<{ usuarioId: string }> }) {
  const { usuarioId } = await params;
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relaySolicitarConvite(request, usuarioId, backendUrl);
}
