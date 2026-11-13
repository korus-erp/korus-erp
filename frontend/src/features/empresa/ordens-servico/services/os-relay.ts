import { consultSession, resolveBackendBaseUrl } from "../../../session/services/session-service";
import { readSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie";
import { readJsonBody } from "../../services/request-body";
import { isUuid } from "../../model/identifiers";
import { hasOnlySingleParams, validPaginationParams } from "../../services/empresa-get-relay";
import { cpfValido, situacoes, validarProposta, validarRecepcao, type PropostaInput, type Recepcao } from "../model/os";

const fail = (status: number) => Response.json({ code: status === 409 ? "CONFLICT" : "REQUEST_FAILED" }, { status, headers: { "Cache-Control": "no-store" } });
type Target = { osId?: string; proposta?: boolean };
export async function relayOs(request: Request, backendUrl: string | undefined, target: Target = {}, backendRequest: typeof fetch = fetch): Promise<Response> {
  const source = new URL(request.url), params = source.searchParams;
  const read = request.method === "GET";
  if (!read && request.method !== "POST") return fail(405);
  if (target.proposta && (!target.osId || read)) return fail(405);
  if (target.osId && !isUuid(target.osId)) return fail(400);
  const allowed = target.osId || !read ? ["filialId"] : ["filialId", "pagina", "limite", "situacao", "cpf", "busca"];
  if (!hasOnlySingleParams(params, allowed) || !validPaginationParams(params)) return fail(400);
  const filialId = params.get("filialId");
  if (params.has("filialId") && (!filialId || !isUuid(filialId))) return fail(400);
  if (params.has("situacao") && !situacoes.includes(params.get("situacao") as (typeof situacoes)[number])) return fail(400);
  if (params.has("cpf") && !cpfValido(params.get("cpf") ?? "")) return fail(400);
  if (params.has("busca") && (!params.get("busca")?.trim() || (params.get("busca")?.trim().length ?? 0) > 100)) return fail(400);
  if (!read && request.headers.get("origin") !== source.origin) return fail(403);
  if (!read && request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return fail(400);
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401);
  const session = await consultSession(token, backendUrl, backendRequest);
  if (session.status !== "authenticated") return fail(session.status === "unavailable" ? 503 : 401);
  const identity = session.identity;
  if (identity.perfil === "SUPER_ADMIN" || !identity.empresaId || (!read && !filialId)) return fail(403);
  if (target.proposta && identity.perfil !== "ADMINISTRADOR") return fail(403);
  if (identity.perfil === "OPERACIONAL" && (!filialId || identity.filialId?.toLowerCase() !== filialId.toLowerCase())) return fail(403);
  if (identity.perfil === "ADMINISTRADOR" && filialId && identity.filiaisAtivas && !identity.filiaisAtivas.some(f => f.id.toLowerCase() === filialId.toLowerCase())) return fail(403);
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503);
  const path = `/empresas/${identity.empresaId}${filialId ? `/filiais/${filialId}` : ""}/ordens-servico${target.osId ? `/${target.osId}` : ""}${target.proposta ? "/propostas" : ""}`;
  const dest = new URL(path, base);
  params.delete("filialId");
  dest.search = params.toString();
  let body: unknown;
  if (!read) {
    body = await readJsonBody(request, 20_000);
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400);
    const record = body as Record<string, unknown>;
    if (typeof record.chaveIdempotencia !== "string" || !isUuid(record.chaveIdempotencia)) return fail(400);
    try { if (target.proposta ? validarProposta(body as PropostaInput) : validarRecepcao(body as Recepcao)) return fail(400); }
    catch { return fail(400); }
  }
  try {
    const response = await backendRequest(dest, { method: request.method, headers: { Cookie: `${SESSION_COOKIE}=${token}`, ...(!read ? { Origin: source.origin, "Content-Type": "application/json" } : {}) }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000), ...(!read ? { body: JSON.stringify(body) } : {}) });
    if (!response.ok) return fail([400, 401, 403, 404, 409].includes(response.status) ? response.status : 503);
    return Response.json(await response.json(), { status: response.status, headers: { "Cache-Control": "no-store" } });
  } catch { return fail(503); }
}
