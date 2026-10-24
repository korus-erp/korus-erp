import { relayFiliaisAtivas } from "@/features/empresa/shell/services/filial-context-relay";

export async function GET(
  request: Request,
  context: { params: Promise<{ empresaId: string }> },
): Promise<Response> {
  const { empresaId } = await context.params;
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayFiliaisAtivas(request, backendUrl, empresaId);
}
