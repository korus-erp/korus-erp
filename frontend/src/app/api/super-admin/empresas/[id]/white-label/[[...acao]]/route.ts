import { relayWhiteLabel } from "@/features/super-admin/empresas/services/white-label-relay";

async function handle(request: Request, context: { params: Promise<{ id: string; acao?: string[] }> }) {
  const { id, acao = [] } = await context.params;
  const backend = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayWhiteLabel(request, id, acao, backend);
}

export const GET = handle;
export const PATCH = handle;
export const POST = handle;
export const PUT = handle;
