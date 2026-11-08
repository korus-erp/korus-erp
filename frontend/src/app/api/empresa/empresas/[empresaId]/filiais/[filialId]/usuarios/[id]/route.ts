import { relayOperacionais } from "@/features/empresa/usuarios/services/operacionais-relay";
function backendUrl(): string | undefined {
  return (
    process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production"
      ? undefined
      : "http://127.0.0.1:3333")
  );
}
export async function GET(
  request: Request,
  context: {
    params: Promise<{ empresaId: string; filialId: string; id: string }>;
  },
): Promise<Response> {
  const { empresaId, filialId, id } = await context.params;
  return relayOperacionais(request, backendUrl(), {
    empresaId,
    filialId,
    usuarioId: id,
  });
}
export async function PATCH(
  request: Request,
  context: {
    params: Promise<{ empresaId: string; filialId: string; id: string }>;
  },
): Promise<Response> {
  const { empresaId, filialId, id } = await context.params;
  return relayOperacionais(request, backendUrl(), {
    empresaId,
    filialId,
    usuarioId: id,
  });
}
