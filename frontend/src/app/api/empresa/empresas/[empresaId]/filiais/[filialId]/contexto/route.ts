import { relayValidacaoFilial } from "@/features/empresa/shell/services/filial-context-relay";

export async function GET(
  request: Request,
  context: { params: Promise<{ empresaId: string; filialId: string }> },
): Promise<Response> {
  const { empresaId, filialId } = await context.params;
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayValidacaoFilial(request, backendUrl, empresaId, filialId);
}
