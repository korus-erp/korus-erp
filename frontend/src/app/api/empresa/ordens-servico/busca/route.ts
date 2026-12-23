import { relayOs } from "@/features/empresa/ordens-servico/services/os-relay";

export const POST = (request: Request) => relayOs(
  request,
  process.env.KORUS_BACKEND_URL ?? (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333"),
  { kind: "busca" },
);
