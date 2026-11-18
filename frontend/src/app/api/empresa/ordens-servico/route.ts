import { relayOs } from "@/features/empresa/ordens-servico/services/os-relay";
const backendUrl = () => process.env.KORUS_BACKEND_URL ?? (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333");
export const GET = (request: Request) => relayOs(request, backendUrl(), { kind: "lista" });
export const POST = (request: Request) => relayOs(request, backendUrl(), { kind: "lista" });
