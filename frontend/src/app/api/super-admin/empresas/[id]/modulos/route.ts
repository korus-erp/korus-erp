import { relayModulosEmpresa } from "@/features/super-admin/empresas/services/modulos-empresa-relay";

async function handle(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const backend = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayModulosEmpresa(request, id, backend);
}

export const GET = handle;
export const PATCH = handle;
