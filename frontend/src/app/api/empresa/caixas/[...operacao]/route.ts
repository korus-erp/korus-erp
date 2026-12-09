import { relayCaixas } from "@/features/empresa/caixas/services/caixas-relay";

type Context = { params: Promise<{ operacao: string[] }> };

async function handle(request: Request, { params }: Context) {
  const { operacao } = await params;
  const backend = process.env.KORUS_BACKEND_URL ?? (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayCaixas(request, backend, operacao);
}

export const GET = handle;
export const POST = handle;
