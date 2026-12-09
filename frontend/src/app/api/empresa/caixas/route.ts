import { relayOs } from "@/features/empresa/ordens-servico/services/os-relay";
import { relayCaixas } from "@/features/empresa/caixas/services/caixas-relay";

const backendUrl = () => process.env.KORUS_BACKEND_URL ?? (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  if (query.has("pagina") || query.has("limite") || query.get("estado") === "FECHADO")
    return relayCaixas(request, backendUrl());
  return relayOs(request, backendUrl(), { kind: "caixas" });
}

export async function POST(request: Request) {
  return relayCaixas(request, backendUrl());
}
