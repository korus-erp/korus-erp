import { relayProposta } from "@/features/publico/proposta/services/proposta-relay";

const backendUrl = () => process.env.KORUS_BACKEND_URL ?? (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");

export async function POST(request: Request) { return relayProposta(request, backendUrl()); }
