import { relayImportacao } from "@/features/empresa/produtos/services/importacao-relay";

export async function GET(
  request: Request,
  context: { params: Promise<{ empresaId: string; filialId: string }> },
) {
  const { empresaId, filialId } = await context.params;
  const backendUrl =
    process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production"
      ? undefined
      : "http://127.0.0.1:3333");
  return relayImportacao(request, backendUrl, empresaId, filialId, "exportar");
}
