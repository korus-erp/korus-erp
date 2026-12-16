import { relayPdv } from "@/features/empresa/vendas/services/pdv-relay";

async function handle(request: Request, { params }: { params: Promise<{ operacao?: string[] }> }) {
  const { operacao } = await params;
  const backend = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayPdv(request, backend, operacao ?? []);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
