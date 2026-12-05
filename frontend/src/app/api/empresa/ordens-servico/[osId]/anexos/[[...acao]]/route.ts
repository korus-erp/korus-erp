import { relayAnexos } from "@/features/empresa/ordens-servico/services/anexos-relay";
export const runtime = "nodejs";
export const maxDuration = 120;
async function handle(
  request: Request,
  context: { params: Promise<{ osId: string; acao?: string[] }> },
) {
  const { osId, acao = [] } = await context.params;
  const backend =
    process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV !== "production"
      ? "http://127.0.0.1:3333"
      : undefined);
  return relayAnexos(request, backend, osId, acao);
}
export { handle as GET, handle as POST, handle as DELETE, handle as HEAD };
