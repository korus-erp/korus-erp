import {
  readSessionToken,
  SESSION_COOKIE,
} from "../../../session/services/session-cookie.ts";
import { resolveBackendBaseUrl } from "../../../session/services/session-service.ts";
import {
  hasOnlySingleParams,
  isUuid,
  relayEmpresaGet,
  validPaginationParams,
} from "../../services/empresa-get-relay.ts";
import { readJsonBody } from "../../services/request-body.ts";
import {
  historicoPublico,
  isHistoricoBloqueios,
} from "../model/historico-bloqueios.ts";
import {
  isOperacionaisPage,
  isOperacional,
  isSituacao,
  normalizarCadastro,
  normalizarJustificativa,
  operacionalPublico,
} from "../model/operacional.ts";

type Alvo = {
  empresaId: string;
  filialId: string | null;
  usuarioId?: string;
  acao?:
    | "convite"
    | "transferencia"
    | "bloquear"
    | "desbloquear"
    | "historico-bloqueios";
};
function fail(status: number, code: string): Response {
  return Response.json(
    { code },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
function validQuery(p: URLSearchParams): boolean {
  return (
    hasOnlySingleParams(p, ["pagina", "limite", "busca", "estado"]) &&
    validPaginationParams(p) &&
    (!p.has("busca") || (p.get("busca") ?? "").trim().length <= 254) &&
    (!p.has("estado") || isSituacao(p.get("estado")))
  );
}
async function conviteSemPayload(
  request: Request,
  timeoutMs: number,
): Promise<boolean> {
  if (!request.body) return true;
  let reader: ReadableStreamDefaultReader<Uint8Array>;
  try {
    reader = request.body.getReader();
  } catch {
    return false;
  }
  let completed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    // Next.js pode representar um POST sem conteúdo por um stream vazio.
    // Não confiar apenas na presença do stream nem em Content-Length.
    for (let chunks = 0; chunks <= 16; chunks++) {
      const part = await Promise.race([reader.read(), timeout]);
      if (part === null) return false;
      if (part.done) {
        completed = true;
        return true;
      }
      if (part.value.byteLength > 0) return false;
    }
    return false;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
    if (completed) reader.releaseLock();
    else void reader.cancel().catch(() => {});
  }
}
export async function relayOperacionais(
  request: Request,
  backendUrl: string | undefined,
  alvo: Alvo,
  backendRequest: typeof fetch = fetch,
  timeoutMs = 5_000,
): Promise<Response> {
  const { empresaId, filialId, usuarioId, acao } = alvo;
  if (
    !isUuid(empresaId) ||
    (filialId !== null && !isUuid(filialId)) ||
    (usuarioId !== undefined && (!filialId || !isUuid(usuarioId))) ||
    (acao && !usuarioId)
  )
    return fail(400, "INVALID_REQUEST");
  const path = `/empresas/${empresaId}${filialId ? `/filiais/${filialId}` : ""}/usuarios${usuarioId ? `/${usuarioId}` : ""}${acao ? `/${acao}` : ""}`;
  let response: Response;
  let destinoId = filialId;
  const isGet = request.method === "GET";
  if (isGet) {
    if (acao && acao !== "historico-bloqueios")
      return fail(405, "METHOD_NOT_ALLOWED");
    response = await relayEmpresaGet(
      request,
      backendUrl,
      path,
      acao === "historico-bloqueios"
        ? (p) =>
            hasOnlySingleParams(p, ["pagina", "limite"]) &&
            validPaginationParams(p)
        : usuarioId
          ? (p) => !p.toString()
          : validQuery,
      backendRequest,
      timeoutMs,
    );
    if (!response.ok) return response;
  } else {
    if (acao === "historico-bloqueios") return fail(405, "METHOD_NOT_ALLOWED");
    const method = usuarioId && !acao ? "PATCH" : "POST";
    if (request.method !== method || !filialId)
      return fail(405, "METHOD_NOT_ALLOWED");
    const url = new URL(request.url);
    if (url.search) return fail(400, "INVALID_REQUEST");
    const origin = request.headers.get("origin");
    if (!origin || origin !== url.origin)
      return fail(403, "ORIGIN_NOT_ALLOWED");
    const token = readSessionToken(request.headers.get("cookie"));
    if (!token) return fail(401, "SESSION_INVALID");
    let body: unknown;
    if (acao === "convite") {
      if (!(await conviteSemPayload(request, timeoutMs)))
        return fail(400, "INVALID_REQUEST");
    } else {
      if (
        request.headers
          .get("content-type")
          ?.split(";", 1)[0]
          ?.trim()
          .toLowerCase() !== "application/json"
      )
        return fail(400, "INVALID_REQUEST");
      const input = await readJsonBody(request, timeoutMs);
      if (acao === "transferencia") {
        if (
          !input ||
          typeof input !== "object" ||
          Array.isArray(input) ||
          Object.keys(input).length !== 1 ||
          !("filialDestinoId" in input) ||
          typeof input.filialDestinoId !== "string" ||
          !isUuid(input.filialDestinoId)
        )
          return fail(400, "INVALID_REQUEST");
        destinoId = input.filialDestinoId;
        body = { filialDestinoId: destinoId };
      } else if (acao === "bloquear" || acao === "desbloquear") {
        body = normalizarJustificativa(input);
        if (!body) return fail(400, "INVALID_REQUEST");
      } else {
        body = normalizarCadastro(input);
        if (!body) return fail(400, "INVALID_REQUEST");
      }
    }
    const base = resolveBackendBaseUrl(backendUrl);
    if (!base) return fail(503, "SERVICE_UNAVAILABLE");
    try {
      response = await backendRequest(new URL(path, base), {
        method,
        headers: {
          Cookie: `${SESSION_COOKIE}=${token}`,
          Origin: origin,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return fail(503, "SERVICE_UNAVAILABLE");
    }
    if ([400, 401, 403, 404, 409, 429].includes(response.status))
      return fail(response.status, "OPERATION_REJECTED");
  }
  const expected =
    isGet ||
    request.method === "PATCH" ||
    acao === "transferencia" ||
    acao === "bloquear" ||
    acao === "desbloquear"
      ? 200
      : acao === "convite"
        ? 202
        : 201;
  if (response.status !== expected) return fail(503, "SERVICE_UNAVAILABLE");
  try {
    const value: unknown = await response.json();
    let result: unknown;
    if (acao === "historico-bloqueios") {
      const p = new URL(request.url).searchParams;
      if (
        !isHistoricoBloqueios(value) ||
        value.empresaId !== empresaId ||
        value.filialId !== filialId ||
        value.usuarioId !== usuarioId ||
        value.pagina !== Number(p.get("pagina") ?? 1) ||
        value.limite !== Number(p.get("limite") ?? 20)
      )
        return fail(503, "SERVICE_UNAVAILABLE");
      result = historicoPublico(value);
    } else if (acao === "convite") {
      if (
        !value ||
        typeof value !== "object" ||
        !("estado" in value) ||
        value.estado !== "SOLICITADO"
      )
        return fail(503, "SERVICE_UNAVAILABLE");
      result = { estado: "SOLICITADO" };
    } else if (isGet && !usuarioId) {
      const p = new URL(request.url).searchParams;
      if (
        !isOperacionaisPage(value) ||
        value.pagina !== Number(p.get("pagina") ?? 1) ||
        value.limite !== Number(p.get("limite") ?? 20) ||
        value.itens.some(
          (u) =>
            u.empresaId !== empresaId ||
            (filialId !== null && u.filialId !== filialId),
        )
      )
        return fail(503, "SERVICE_UNAVAILABLE");
      result = {
        itens: value.itens.map(operacionalPublico),
        total: value.total,
        pagina: value.pagina,
        limite: value.limite,
      };
    } else {
      if (
        !isOperacional(value) ||
        value.empresaId !== empresaId ||
        value.filialId !== destinoId ||
        (acao === "bloquear" && value.estado !== "BLOQUEADA") ||
        (acao === "desbloquear" && value.estado !== "ATIVA") ||
        (usuarioId && value.id !== usuarioId)
      )
        return fail(503, "SERVICE_UNAVAILABLE");
      result = operacionalPublico(value);
    }
    return Response.json(result, {
      status: expected,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return fail(503, "SERVICE_UNAVAILABLE");
  }
}
