import { consultSession, resolveBackendBaseUrl } from "../../../session/services/session-service.ts";
import { readSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie.ts";
import { hasOnlySingleParams, isUuid, relayModuleDisabled, validPaginationParams } from "../../services/empresa-get-relay.ts";
import { readJsonBody } from "../../services/request-body.ts";

const noStore = { "Cache-Control": "no-store" };
const fail = (status: number, code = "REQUEST_FAILED") => Response.json({ code }, { status, headers: noStore });

export async function relayCaixas(
  request: Request,
  backendUrl: string | undefined,
  path: readonly string[] = [],
  backendRequest: typeof fetch = fetch,
): Promise<Response> {
  const source = new URL(request.url);
  const params = source.searchParams;
  const [caixaId, operacao] = path;
  const read = request.method === "GET";
  if (path.length > 2 || (caixaId !== undefined && !isUuid(caixaId)) ||
      (operacao !== undefined && !["fundos", "sangrias", "fechamento"].includes(operacao)))
    return fail(404);
  if ((read && operacao) || (!read && (request.method !== "POST" || (caixaId && !operacao))))
    return fail(405);

  const lista = read && !caixaId;
  if (!hasOnlySingleParams(params, lista ? ["filialId", "estado", "pagina", "limite"] : ["filialId"]) ||
      !validPaginationParams(params) ||
      (params.has("estado") && !["ABERTO", "FECHADO"].includes(params.get("estado") ?? "")))
    return fail(400);
  const filialId = params.get("filialId");
  if (!filialId || !isUuid(filialId)) return fail(400);
  if (!read && request.headers.get("origin") !== source.origin) return fail(403);
  if (!read && request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
    return fail(400);

  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401);
  const session = await consultSession(token, backendUrl, backendRequest);
  if (session.status !== "authenticated")
    return fail(session.status === "unavailable" ? 503 : session.status === "forbidden" ? 403 : 401);
  const { identity } = session;
  const filial = filialId.toLowerCase();
  if (identity.perfil === "SUPER_ADMIN" || !identity.empresaId) return fail(403);
  if (identity.perfil === "OPERACIONAL") {
    if (!lista || identity.filialId?.toLowerCase() !== filial ||
        params.get("estado") !== "ABERTO" || params.has("pagina") || params.has("limite")) return fail(403);
  } else if (!identity.filiaisAtivas?.some(item => item.id.toLowerCase() === filial)) {
    return fail(403);
  }

  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503);
  const dest = new URL(["", "empresas", identity.empresaId, "filiais", filial, "caixas", ...path].join("/"), base);
  params.delete("filialId");
  dest.search = params.toString();
  let body: string | undefined;
  if (!read) {
    const input = await readJsonBody(request, 20_000);
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        !("chaveIdempotencia" in input) || typeof input.chaveIdempotencia !== "string" ||
        !isUuid(input.chaveIdempotencia)) return fail(400);
    body = JSON.stringify(input);
  }

  try {
    const response = await backendRequest(dest, {
      method: request.method,
      headers: { Cookie: `${SESSION_COOKIE}=${token}`, ...(!read ? { Origin: source.origin, "Content-Type": "application/json" } : {}) },
      body, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000),
    });
    const modulo = await relayModuleDisabled(response);
    if (modulo) return modulo;
    if (response.status === 409 && operacao === "sangrias") {
      const error = await response.json().catch(() => null);
      if (error?.code === "SALDO_INSUFICIENTE")
        return fail(409, "SALDO_INSUFICIENTE");
    }
    if (!response.ok) return fail([400, 401, 403, 404, 409].includes(response.status) ? response.status : 503);
    const data = await response.json();
    return Response.json(data, { status: response.status, headers: noStore });
  } catch {
    return fail(503);
  }
}
