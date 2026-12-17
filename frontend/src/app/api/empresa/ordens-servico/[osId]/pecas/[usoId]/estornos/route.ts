import { relayOs } from "@/features/empresa/ordens-servico/services/os-relay";

const backendUrl = () => process.env.KORUS_BACKEND_URL ?? (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");

export async function POST(request: Request, context: { params: Promise<{ osId: string; usoId: string }> }) {
  const { osId, usoId } = await context.params;
  return relayOs(request, backendUrl(), { kind: "correcao-peca", osId, comando: "estorno-peca", referenciaId: usoId });
}
