import { relayOs } from "@/features/empresa/ordens-servico/services/os-relay";
const backendUrl = () => process.env.KORUS_BACKEND_URL ?? (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
export async function GET(request: Request, context: { params: Promise<{ osId: string }> }) { const { osId } = await context.params; return relayOs(request, backendUrl(), { kind: "pagamentos", osId }); }
export async function POST(request: Request, context: { params: Promise<{ osId: string }> }) { const { osId } = await context.params; return relayOs(request, backendUrl(), { kind: "comando", osId, comando: "pagamentos" }); }
