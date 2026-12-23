import { relayClientes, type ParametrosClientes } from "@/features/empresa/clientes/services/clientes-relay";

async function enviar(request: Request, context: { params: Promise<ParametrosClientes & { filialId: string }> }) {
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayClientes(request, backendUrl, await context.params);
}

export const GET = enviar;
export const POST = enviar;
export const PATCH = enviar;
