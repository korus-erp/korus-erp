import {
  readSessionToken,
  SESSION_COOKIE,
} from "../../../session/services/session-cookie.ts";
import { resolveBackendBaseUrl } from "../../../session/services/session-service.ts";
import { isUuid } from "../../model/identifiers.ts";
import { relayModuleDisabled } from "../../services/empresa-get-relay.ts";
import { readJsonBody } from "../../services/request-body.ts";
import { isResultadoImportacao } from "../model/importacao.ts";

export async function relayImportacao(
  request: Request,
  backendUrl: string | undefined,
  empresaId: string,
  filialId: string,
  acao: "previa" | "confirmar" | "exportar",
  backendRequest: typeof fetch = fetch,
): Promise<Response> {
  const fail = (status: number) =>
    Response.json(
      { code: "IMPORTACAO_INDISPONIVEL" },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  const url = new URL(request.url);
  const exportar = acao === "exportar";
  if (![empresaId, filialId].every(isUuid) || url.search) return fail(400);
  if (request.method !== (exportar ? "GET" : "POST")) return fail(405);
  const origin = request.headers.get("origin");
  if (!exportar && origin !== url.origin) return fail(403);
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401);
  let body: unknown;
  if (!exportar) {
    if (
      request.headers
        .get("content-type")
        ?.split(";")[0]
        .trim()
        .toLowerCase() !== "application/json"
    )
      return fail(400);
    body = await readJsonBody(request, 10_000, 6_100_000);
    if (!body) return fail(400);
  }
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503);
  let response: Response;
  try {
    response = await backendRequest(
      new URL(
        `/empresas/${empresaId}/filiais/${filialId}/produtos/${exportar ? "exportar" : `importacao/${acao}`}`,
        base,
      ),
      {
        method: request.method,
        headers: {
          Cookie: `${SESSION_COOKIE}=${token}`,
          ...(!exportar
            ? { Origin: origin!, "Content-Type": "application/json" }
            : {}),
        },
        ...(!exportar ? { body: JSON.stringify(body) } : {}),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      },
    );
  } catch {
    return fail(503);
  }
  const modulo = await relayModuleDisabled(response);
  if (modulo) return modulo;
  if ([400, 401, 403, 404, 409, 413].includes(response.status))
    return fail(response.status);
  if (response.status !== (exportar ? 200 : 201)) return fail(503);
  try {
    if (exportar) {
      if (!response.headers.get("content-type")?.startsWith("text/csv"))
        return fail(503);
      return new Response(response.body, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="catalogo-produtos.csv"',
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const result: unknown = await response.json();
    if (!isResultadoImportacao(result)) return fail(503);
    return Response.json(result, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return fail(503);
  }
}
