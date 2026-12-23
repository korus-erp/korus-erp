import { resolveBackendBaseUrl } from "@/features/session/services/session-service";
import {
  clearedSessionCookie,
  readSessionToken,
  requiresSecureSessionCookie,
  SESSION_COOKIE,
} from "@/features/session/services/session-cookie";
import { resolveLoginProxy } from "@/features/session/services/login-proxy";

const operations = new Map([
  ["", "GET"],
  ["nome", "PATCH"],
  ["trocas-email", "POST"],
  ["trocas-email/confirmar", "POST"],
  ["senha", "POST"],
]);
type Context = { params: Promise<{ acao?: string[] }> };

async function relay(request: Request, { params }: Context) {
  const action = ((await params).acao ?? []).join("/");
  const url = new URL(request.url);
  const headers = new Headers({ "Cache-Control": "no-store" });
  const empty = (status: number) => new Response(null, { status, headers });
  if (url.search || operations.get(action) !== request.method)
    return empty(400);
  const write = request.method !== "GET";
  if (write && request.headers.get("origin") !== url.origin) return empty(403);
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return empty(401);
  const base = resolveBackendBaseUrl(
    process.env.KORUS_BACKEND_URL ??
      (process.env.NODE_ENV === "production"
        ? undefined
        : "http://127.0.0.1:3333"),
  );
  if (!base) return empty(503);
  let proxyHeaders: Record<string, string> = {};
  if (action === "senha" || action === "trocas-email") {
    const proxy = resolveLoginProxy(request, url.origin, base.origin, process.env);
    if (!proxy.ok) {
      headers.set("Retry-After", "30");
      return empty(503);
    }
    proxyHeaders = proxy.headers;
  }
  try {
    const endpoint = new URL(
      "/auth/minha-conta" + (action ? "/" + action : ""),
      base,
    );
    const result = await fetch(endpoint, {
      method: request.method,
      headers: {
        Cookie: `${SESSION_COOKIE}=${token}`,
        ...proxyHeaders,
        ...(write
          ? { Origin: url.origin, "Content-Type": "application/json" }
          : {}),
      },
      body: write ? await request.text() : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (result.status === 401 || result.status === 204)
      headers.set(
        "Set-Cookie",
        clearedSessionCookie(requiresSecureSessionCookie(url)),
      );
    if (!result.ok || result.status === 204) return empty(result.status);
    const data = await result.json();
    if (
      !action &&
      typeof data.nome === "string" &&
      typeof data.email === "string" &&
      typeof data.pendente === "boolean"
    )
      return Response.json(
        { nome: data.nome, email: data.email, pendente: data.pendente },
        { headers },
      );
    if (action === "nome" && typeof data.nome === "string")
      return Response.json({ nome: data.nome }, { headers });
    if (action === "trocas-email" && result.status === 202) return empty(202);
    return empty(503);
  } catch {
    return empty(503);
  }
}
export { relay as GET, relay as PATCH, relay as POST };
