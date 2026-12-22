import {
  consultSession,
  resolveBackendBaseUrl,
} from "../../../session/services/session-service";
import {
  readSessionToken,
  SESSION_COOKIE,
} from "../../../session/services/session-cookie";
import { isUuid } from "../../model/identifiers";
import { relayModuleDisabled } from "../../services/empresa-get-relay";
import { readJsonBody } from "../../services/request-body";

const privacy = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const fail = (status: number) =>
  Response.json(
    {
      statusCode: status,
      code: status >= 500 ? "INTERNAL" : "VALIDATION",
      message:
        status === 503
          ? "Não foi possível acessar o armazenamento de arquivos. Tente novamente em instantes."
          : "Não foi possível concluir a operação.",
      requestId: crypto.randomUUID(),
    },
    { status, headers: privacy },
  );
const types: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/png": "png",
  "application/pdf": "pdf",
};
const MAX_HTTP = 10_016_384;
export async function relayAnexos(
  request: Request,
  backend: string | undefined,
  osId: string,
  acao: string[],
  fetcher: typeof fetch = fetch,
) {
  if (
    process.env.OS_ATTACHMENTS_ENABLED !== "true" ||
    process.env.NODE_ENV === "production"
  )
    return fail(503);
  const url = new URL(request.url),
    branch = url.searchParams.get("filialId"),
    method = request.method;
  if (
    !branch ||
    !isUuid(branch) ||
    !isUuid(osId) ||
    [...url.searchParams].length !== 1
  )
    return fail(400);
  const [id, modo] = acao;
  if ((id && !isUuid(id)) || acao.length > 2) return fail(400);
  const upload = method === "POST" && !acao.length,
    excluir = method === "DELETE" && acao.length === 1;
  const binary =
    method === "GET" &&
    acao.length === 2 &&
    ["visualizar", "download"].includes(modo);
  if (!upload && !excluir && !binary && !(method === "GET" && !acao.length))
    return fail(405);
  if ((upload || excluir) && request.headers.get("origin") !== url.origin)
    return fail(403);
  if (request.headers.has("range")) return fail(416);
  const token = readSessionToken(request.headers.get("cookie")),
    base = resolveBackendBaseUrl(backend);
  const session = await consultSession(token, backend, fetcher);
  if (session.status !== "authenticated")
    return fail(
      session.status === "unavailable"
        ? 503
        : session.status === "forbidden"
          ? 403
          : 401,
    );
  const identity = session.identity;
  if (
    !base ||
    !identity.empresaId ||
    identity.perfil === "SUPER_ADMIN" ||
    (identity.perfil === "OPERACIONAL"
      ? identity.filialId !== branch
      : !identity.filiaisAtivas?.some((f) => f.id === branch))
  )
    return fail(403);
  const path =
    `/empresas/${identity.empresaId}/filiais/${branch}/ordens-servico/${osId}/anexos` +
    (acao.length ? "/" + acao.join("/") : "");
  const headers = new Headers({ Cookie: `${SESSION_COOKIE}=${token}` });
  const options: RequestInit & { duplex?: "half" } = {
    method,
    headers,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(120000)]),
  };
  if (upload || excluir) headers.set("Origin", url.origin);
  if (upload) {
    const length = request.headers.get("content-length"),
      type = request.headers.get("content-type") ?? "";
    if (
      !/^multipart\/form-data;\s*boundary=(?:"[\w'()+,./:=? -]{1,70}"|[\w'()+,./:=?-]{1,70})$/i.test(
        type,
      ) ||
      !request.body
    )
      return fail(400);
    if (!length || !/^\d+$/.test(length)) return fail(411);
    if (Number(length) > MAX_HTTP) return fail(413);
    let read = 0;
    options.body = request.body.pipeThrough(
      new TransformStream({
        transform(chunk, ctrl) {
          read += chunk.byteLength;
          if (read > Number(length)) throw new Error("Tamanho inválido");
          ctrl.enqueue(chunk);
        },
      }),
    );
    options.duplex = "half";
    headers.set("Content-Type", type);
    headers.set("Content-Length", length);
  }
  if (excluir) {
    if (
      request.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return fail(415);
    const body = await readJsonBody(request, 4096);
    if (
      !body ||
      typeof body !== "object" ||
      !("justificativa" in body) ||
      typeof body.justificativa !== "string" ||
      Object.keys(body).length !== 1
    )
      return fail(400);
    options.body = JSON.stringify(body);
    headers.set("Content-Type", "application/json");
  }
  try {
    const upstream = await fetcher(new URL(path, base), options);
    const modulo = await relayModuleDisabled(upstream, privacy);
    if (modulo) return modulo;
    if (!upstream.ok) {
      if (!upstream.bodyUsed) await upstream.body?.cancel();
      return fail(upstream.status);
    }
    if (binary) {
      const type = upstream.headers.get("content-type")?.split(";")[0] ?? "",
        length = upstream.headers.get("content-length");
      if (
        !Object.hasOwn(types, type) ||
        (type === "application/pdf" && modo !== "download") ||
        !length ||
        !/^\d+$/.test(length) ||
        Number(length) > 10_000_000
      ) {
        await upstream.body?.cancel();
        return fail(502);
      }
      return new Response(upstream.body, {
        headers: {
          ...privacy,
          "Content-Type": type,
          "Content-Length": length,
          "Content-Disposition": `${modo === "download" ? "attachment" : "inline"}; filename="anexo-${id}.${types[type]}"`,
          "Content-Security-Policy":
            "sandbox; default-src 'none'; frame-ancestors 'none'",
        },
      });
    }
    return Response.json(await upstream.json(), {
      status: upstream.status,
      headers: privacy,
    });
  } catch {
    return fail(503);
  }
}
