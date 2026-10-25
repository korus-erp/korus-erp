import { relayEstoque } from "@/features/empresa/estoque/services/estoque-relay";

async function relay(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  return relayEstoque(
    request,
    (await context.params).path,
    process.env.KORUS_BACKEND_URL ??
      (process.env.NODE_ENV === "production"
        ? undefined
        : "http://127.0.0.1:3333"),
  );
}
export { relay as GET, relay as POST };
