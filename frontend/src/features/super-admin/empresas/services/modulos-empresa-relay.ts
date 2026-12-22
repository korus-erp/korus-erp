import { readJsonBody } from "@/features/empresa/services/request-body";
import { isUuid } from "@/features/empresa/model/identifiers";
import { readSessionToken, SESSION_COOKIE } from "@/features/session/services/session-cookie";
import { consultSession, resolveBackendBaseUrl, SESSION_TIMEOUT_MS } from "@/features/session/services/session-service";
import { interpretarAlteracao, interpretarConfiguracao } from "../model/modulos-empresa";

const headersPrivados = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

function falha(statusCode: number, code: string, message: string) {
  return Response.json({ statusCode, code, message, requestId: crypto.randomUUID() }, {
    status: statusCode, headers: headersPrivados,
  });
}

function indisponivel() {
  return falha(503, "INTERNAL", "Não foi possível consultar a configuração modular.");
}

export async function relayModulosEmpresa(
  request: Request, empresaId: string, backendUrl: string | undefined, encaminhar: typeof fetch = fetch,
) {
  const url = new URL(request.url);
  const metodo = request.method;
  if (metodo !== "GET" && metodo !== "PATCH") return falha(405, "METHOD_NOT_ALLOWED", "Método indisponível.");
  if (!isUuid(empresaId) || url.search) return falha(400, "VALIDATION", "Requisição inválida.");
  if (metodo === "PATCH" && request.headers.get("origin") !== url.origin) {
    return falha(403, "AUTHORIZATION", "Origem não autorizada.");
  }
  const token = readSessionToken(request.headers.get("cookie"));
  const session = await consultSession(token, backendUrl, encaminhar, SESSION_TIMEOUT_MS, request.signal);
  if (session.status === "unauthenticated") return falha(401, "AUTHENTICATION", "Autenticação necessária ou inválida.");
  if (session.status === "unavailable") return indisponivel();
  if (session.status !== "authenticated" || session.identity.perfil !== "SUPER_ADMIN") {
    return falha(403, "AUTHORIZATION", "Seu perfil não permite gerenciar os módulos da empresa.");
  }
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base || !token) return indisponivel();

  const headers = new Headers({ Cookie: `${SESSION_COOKIE}=${token}` });
  let body: string | undefined;
  if (metodo === "PATCH") {
    if (request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
      return falha(400, "VALIDATION", "Use um corpo JSON.");
    }
    const alteracao = interpretarAlteracao(await readJsonBody(request, SESSION_TIMEOUT_MS, 8192));
    if (!alteracao) return falha(400, "VALIDATION", "Revise as alterações e a versão.");
    body = JSON.stringify(alteracao);
    headers.set("Content-Type", "application/json");
    headers.set("Origin", url.origin);
  }
  try {
    const upstream = await encaminhar(new URL(`/super-admin/empresas/${empresaId}/modulos`, base), {
      method: metodo, headers, body, cache: "no-store", redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(SESSION_TIMEOUT_MS)]),
    });
    const value: unknown = await upstream.json();
    if (upstream.status === 200) {
      const configuracao = interpretarConfiguracao(value, empresaId);
      return configuracao ? Response.json(configuracao, { headers: headersPrivados }) : indisponivel();
    }
    if (value && typeof value === "object" && "statusCode" in value && value.statusCode === upstream.status &&
      "code" in value && typeof value.code === "string" &&
      "message" in value && typeof value.message === "string" &&
      "requestId" in value && typeof value.requestId === "string") {
      return Response.json({
        statusCode: value.statusCode, code: value.code, message: value.message, requestId: value.requestId,
      }, { status: upstream.status, headers: headersPrivados });
    }
    return indisponivel();
  } catch {
    return indisponivel();
  }
}
