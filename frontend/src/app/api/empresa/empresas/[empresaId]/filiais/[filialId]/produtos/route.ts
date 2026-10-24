import { relayProdutos } from "@/features/empresa/produtos/services/catalogo-relay";
import { relayCatalogoItem } from "@/features/empresa/produtos/services/catalogo-actions-relay";

export async function POST(request: Request, context: { params: Promise<{ empresaId: string; filialId: string }> }): Promise<Response> {
  const { empresaId, filialId } = await context.params;
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayCatalogoItem(request, backendUrl, { empresaId, filialId, recurso: "produtos" });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ empresaId: string; filialId: string }> },
): Promise<Response> {
  const { empresaId, filialId } = await context.params;
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayProdutos(request, backendUrl, empresaId, filialId);
}
