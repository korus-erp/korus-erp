import { relayOs } from "@/features/empresa/ordens-servico/services/os-relay";

const backendUrl = () => process.env.KORUS_BACKEND_URL ?? (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");

export async function POST(request: Request, context: { params: Promise<{ osId: string; estornoId: string }> }) {
  const { osId, estornoId } = await context.params;
  return relayOs(request, backendUrl(), { kind: "correcao-peca", osId, comando: "conferencia-peca", referenciaId: estornoId });
}
