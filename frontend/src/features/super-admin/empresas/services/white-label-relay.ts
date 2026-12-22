import { readJsonBody } from "@/features/empresa/services/request-body";
import { readSessionToken, SESSION_COOKIE } from "@/features/session/services/session-cookie";
import { resolveBackendBaseUrl } from "@/features/session/services/session-service";

const privacidade = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function falha(statusCode: number, code: string, message = "Não foi possível concluir a operação.") {
  return Response.json({ statusCode, code, message, requestId: crypto.randomUUID() }, {
    status: statusCode, headers: privacidade,
  });
}

export async function relayWhiteLabel(
  request: Request, id: string, segmentos: string[], backendUrl: string | undefined,
  encaminhar: typeof fetch = fetch,
) {
  if (!uuid.test(id)) return falha(400, "VALIDATION");
  const url = new URL(request.url);
  const acao = segmentos.join("/");
  const metodo = request.method;
  const upload = metodo === "PUT" && /^rascunho\/(logo|favicon)$/.test(acao);
  const download = metodo === "GET" && /^preview\/(logo|favicon)$/.test(acao);
  const jsonMutation = (metodo === "PATCH" && acao === "rascunho") ||
    (metodo === "POST" && acao === "publicar");
  if (!upload && !download && !jsonMutation && !(metodo === "GET" && (acao === "" || acao === "preview"))) {
    return falha(405, "METHOD_NOT_ALLOWED");
  }
  const revisao = url.searchParams.get("revisao");
  if (upload || download) {
    if (url.searchParams.size !== 1 || !revisao || !/^\d{1,10}$/.test(revisao)) return falha(400, "VALIDATION");
  } else if (url.search) {
    return falha(400, "VALIDATION");
  }
  if ((upload || jsonMutation) && request.headers.get("origin") !== url.origin) return falha(403, "AUTHORIZATION");
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return falha(401, "AUTHENTICATION");
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return falha(503, "INTERNAL");
  const headers = new Headers({ Cookie: `${SESSION_COOKIE}=${token}` });
  const opcoes: RequestInit & { duplex?: "half" } = {
    method: metodo, headers, redirect: "error", cache: "no-store",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(35_000)]),
  };
  if (upload || jsonMutation) headers.set("Origin", url.origin);
  let excedeuLimite = false;
  if (upload) {
    const tipo = request.headers.get("content-type");
    const limite = acao.endsWith("/favicon") ? 256 * 1024 : 2 * 1024 * 1024;
    if ((tipo !== "image/png" && tipo !== "image/webp") || !request.body) {
      return falha(415, "VALIDATION", "Selecione uma imagem no formato permitido.");
    }
    const tamanho = request.headers.get("content-length");
    if (tamanho !== null && (!/^\d+$/.test(tamanho) || Number(tamanho) > limite)) {
      return falha(413, "VALIDATION", "A imagem excede o tamanho permitido.");
    }
    let bytes = 0;
    opcoes.body = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > limite) {
          excedeuLimite = true;
          controller.error(new Error("Limite de mídia excedido."));
          return;
        }
        controller.enqueue(chunk);
      },
    }));
    opcoes.duplex = "half";
    headers.set("Content-Type", tipo);
  } else if (jsonMutation) {
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return falha(415, "VALIDATION");
    const body = await readJsonBody(request, 5_000, 4_096);
    if (!body || typeof body !== "object" || Array.isArray(body)) return falha(400, "VALIDATION");
    opcoes.body = JSON.stringify(body);
    headers.set("Content-Type", "application/json");
  }
  try {
    const destino = new URL(`/super-admin/empresas/${id}/white-label${acao ? `/${acao}` : ""}`, base);
    if (revisao) destino.searchParams.set("revisao", revisao);
    const upstream = await encaminhar(destino, opcoes);
    if (upstream.ok && download) {
      const tipo = upstream.headers.get("content-type");
      if (tipo !== "image/png" && tipo !== "image/webp") {
        await upstream.body?.cancel();
        return falha(503, "INTERNAL");
      }
      return new Response(upstream.body, {
        headers: { ...privacidade, "Content-Type": tipo, "Cross-Origin-Resource-Policy": "same-origin" },
      });
    }
    if (!upstream.headers.get("content-type")?.startsWith("application/json")) {
      await upstream.body?.cancel();
      return falha(503, "INTERNAL");
    }
    const payload: unknown = await upstream.json();
    return Response.json(payload, { status: upstream.status, headers: privacidade });
  } catch {
    return excedeuLimite
      ? falha(413, "VALIDATION", "A imagem excede o tamanho permitido.")
      : falha(503, "INTERNAL");
  }
}
