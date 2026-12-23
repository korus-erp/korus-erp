import { relayLogoProposta } from "@/features/publico/proposta/services/proposta-relay";

export async function GET(request: Request) {
  const backendUrl = process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
  return relayLogoProposta(request, backendUrl);
}
