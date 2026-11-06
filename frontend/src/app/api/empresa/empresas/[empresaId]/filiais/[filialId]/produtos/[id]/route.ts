import { relayCatalogoItem } from "@/features/empresa/produtos/services/catalogo-actions-relay";

async function handle(request: Request, context: { params: Promise<{ empresaId: string; filialId: string; id: string }> }): Promise<Response> {
  const params = await context.params;
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayCatalogoItem(request, backendUrl, { ...params, recurso: "produtos" });
}
export const GET = handle;
export const PATCH = handle;
export const DELETE = handle;
