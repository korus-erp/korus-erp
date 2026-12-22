import {
  consultSession,
  resolveBackendBaseUrl,
} from "../../../session/services/session-service.ts";
import {
  readSessionToken,
  SESSION_COOKIE,
} from "../../../session/services/session-cookie.ts";
import { relayModuleDisabled } from "../../services/empresa-get-relay";
import { readJsonBody } from "../../services/request-body.ts";
import { isUuid } from "../../model/identifiers.ts";

function fail(status: number) {
  return Response.json(
    { code: status === 409 ? "CONFLICT" : "REQUEST_FAILED" },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
export async function relayEstoque(
  request: Request,
  path: string[],
  backendUrl: string | undefined,
  backendRequest: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const consulta = request.method === "GET";
  const permitido = consulta
    ? (path.length === 1 && ["saldos", "movimentos"].includes(path[0])) ||
      (path.length === 2 && path[0] === "reconciliacao" && isUuid(path[1]))
    : request.method === "POST" &&
      path.length === 1 &&
      path[0] === "movimentos";
  if (!permitido) return fail(404);
  if (!consulta && request.headers.get("origin") !== url.origin)
    return fail(403);
  const allowed = [
    "filialId",
    "produtoId",
    "localId",
    "classificacao",
    "tipo",
    "pagina",
    "limite",
  ];
  for (const key of url.searchParams.keys())
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1)
      return fail(400);
  const filial = url.searchParams.get("filialId");
  if (!filial || !isUuid(filial)) return fail(400);
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401);
  const session = await consultSession(token, backendUrl, backendRequest);
  if (session.status !== "authenticated")
    return fail(session.status === "unavailable" ? 503 : 401);
  const identity = session.identity;
  if (
    identity.perfil === "SUPER_ADMIN" ||
    !identity.empresaId ||
    (identity.perfil === "OPERACIONAL" &&
      identity.filialId?.toLowerCase() !== filial.toLowerCase())
  )
    return fail(403);
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503);
  const destination = new URL(
    `/empresas/${identity.empresaId}/filiais/${filial}/estoque/${path.join("/")}`,
    base,
  );
  url.searchParams.delete("filialId");
  destination.search = url.searchParams.toString();
  let body: unknown;
  if (!consulta) {
    if (
      request.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json"
    )
      return fail(400);
    body = await readJsonBody(request, 5000);
    if (!body || typeof body !== "object" || Array.isArray(body))
      return fail(400);
  }
  try {
    const result = await backendRequest(destination, {
      method: request.method,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: {
        Cookie: `${SESSION_COOKIE}=${token}`,
        ...(!consulta
          ? { Origin: url.origin, "Content-Type": "application/json" }
          : {}),
      },
      ...(!consulta ? { body: JSON.stringify(body) } : {}),
    });
    const modulo = await relayModuleDisabled(result);
    if (modulo) return modulo;
    if (!result.ok)
      return fail(
        [400, 401, 403, 404, 409].includes(result.status) ? result.status : 503,
      );
    return Response.json(await result.json(), {
      status: result.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return fail(503);
  }
}
