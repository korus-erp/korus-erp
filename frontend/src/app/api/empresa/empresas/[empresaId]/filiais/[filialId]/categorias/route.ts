import {
  relayCriarCategoria,
  relayListaCategorias,
} from "@/features/empresa/categorias/services/categoria-relay";

function backendUrl(): string | undefined {
  return process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
}

export async function GET(
  request: Request,
  context: { params: Promise<{ empresaId: string; filialId: string }> },
): Promise<Response> {
  const { empresaId, filialId } = await context.params;
  return relayListaCategorias(request, backendUrl(), empresaId, filialId);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ empresaId: string; filialId: string }> },
): Promise<Response> {
  const { empresaId, filialId } = await context.params;
  return relayCriarCategoria(request, backendUrl(), empresaId, filialId);
}
