import { relayEditarCategoria } from "@/features/empresa/categorias/services/categoria-relay";

export async function PATCH(
  request: Request,
  context: {
    params: Promise<{
      empresaId: string;
      filialId: string;
      categoriaId: string;
    }>;
  },
): Promise<Response> {
  const { empresaId, filialId, categoriaId } = await context.params;
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayEditarCategoria(
    request,
    backendUrl,
    empresaId,
    filialId,
    categoriaId,
  );
}
