import { relayLocais } from "@/features/empresa/locais/services/locais-relay";

async function relay(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  return relayLocais(request, (await context.params).path ?? [], process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333"));
}
export { relay as GET, relay as POST, relay as PATCH };
