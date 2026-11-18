import { relayOs } from "@/features/empresa/ordens-servico/services/os-relay";
import { comandosOs, type ComandoOs } from "@/features/empresa/ordens-servico/model/operacao";
export async function POST(request: Request, context: { params: Promise<{ osId: string; comando: string[] }> }) {
  const { osId, comando: segments } = await context.params;
  const comando = segments.join("/");
  if (!(comandosOs as readonly string[]).includes(comando)) return Response.json({ code: "NOT_FOUND" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return relayOs(request, process.env.KORUS_BACKEND_URL ?? (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333"), { kind: "comando", osId, comando: comando as ComandoOs["tipo"] });
}
