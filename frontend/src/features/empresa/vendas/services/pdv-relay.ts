import { consultSession, resolveBackendBaseUrl } from "../../../session/services/session-service.ts";
import { readSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie.ts";
import { hasOnlySingleParams, isUuid, relayModuleDisabled } from "../../services/empresa-get-relay.ts";
import { readJsonBody } from "../../services/request-body.ts";

const noStore = { "Cache-Control": "no-store" };
const fail = (status: number) => Response.json({ code: "REQUEST_FAILED" }, { status, headers: noStore });

function vendaPermitida(method: string, path: readonly string[]) {
  const [venda, recurso, item] = path;
  if (!path.length) return method === "POST" || method === "GET";
  if (path.length === 1 && venda === "aprovacoes") return method === "GET";
  if (path.length === 2 && venda === "clientes" && recurso === "busca") return method === "POST";
  if (!isUuid(venda)) return false;
  if (path.length === 1) return method === "GET";
  if (path.length === 2) return (method === "PUT" && ["cliente", "ajuste-comercial"].includes(recurso)) ||
    (method === "GET" && ["historico", "devolucoes", "comprovante"].includes(recurso)) ||
    (method === "POST" && ["itens", "cancelamento", "aprovacoes", "conclusao", "devolucoes"].includes(recurso));
  if (path.length === 3 && recurso === "cancelamento" && item === "inspecoes") return method === "POST";
  if (path.length === 4 && recurso === "devolucoes" && isUuid(item) && path[3] === "inspecoes") return method === "POST";
  if (path.length === 4 && recurso === "aprovacoes" && isUuid(item) && path[3] === "decisao") return method === "POST";
  return path.length === 3 && recurso === "itens" && isUuid(item) && (method === "PATCH" || method === "DELETE");
}

function destinoConsulta(input: Record<string, unknown>) {
  const { tipo, termo, produtoId, localId, pagina } = input;
  const query = new URLSearchParams({ paraVenda: "true", limite: "50" });
  if (pagina !== undefined) {
    if (typeof pagina !== "number" || !Number.isInteger(pagina) || pagina < 1 || pagina > 100000) return null;
    query.set("pagina", String(pagina));
  }
  if (tipo === "nome" || tipo === "codigo" || tipo === "imei") {
    if (typeof termo !== "string" || !termo.trim() || termo.length > 120) return null;
    const valor = termo.trim();
    if (tipo === "imei") {
      return {
        recurso: "unidades-fisicas/busca",
        body: { imei: valor, pagina: query.get("pagina") ?? "1", limite: "50" },
      };
    }
    const campo = tipo === "nome" ? "busca" : "codigoBarras";
    // O PDV também tenta classificar o mesmo termo como código de barras e nome.
    if (/^\d{15}$/.test(valor)) {
      return {
        recurso: "produtos/busca",
        body: { [campo]: valor, pagina: query.get("pagina") ?? "1", limite: "50" },
      };
    }
    query.set(campo, valor);
    return { recurso: "produtos", query };
  }
  if (typeof produtoId !== "string" || !isUuid(produtoId)) return null;
  if (tipo === "produto") {
    return { recurso: "produtos/" + produtoId, query: new URLSearchParams({ paraVenda: "true" }) };
  }
  query.set("produtoId", produtoId);
  if (tipo === "saldos") return { recurso: "locais/saldos", query };
  if (tipo === "unidades") {
    if (typeof localId !== "string" || !isUuid(localId)) return null;
    // A consulta operacional filtra por produto. O cliente seleciona somente unidades do local escolhido.
    return { recurso: "unidades-fisicas", query };
  }
  return null;
}

export async function relayPdv(request: Request, backend: string | undefined, path: readonly string[], send = fetch) {
  const source = new URL(request.url);
  const filialId = source.searchParams.get("filialId");
  const fila = path.length === 1 && path[0] === "aprovacoes" && request.method === "GET";
  const lista = !path.length && request.method === "GET";
  const historico = path.length === 2 && ["historico", "devolucoes"].includes(path[1]) && request.method === "GET";
  const permitidos = lista ? ["filialId", "estado", "inicio", "fim", "inicioEm", "fimAntesDe", "clienteId", "vendedorId", "vendedorNome", "pagina", "limite"]
    : fila ? ["filialId", "estado", "pagina", "limite"] : historico ? ["filialId", "pagina", "limite"] : ["filialId"];
  if (!hasOnlySingleParams(source.searchParams, permitidos) || !filialId || !isUuid(filialId)) return fail(400);
  const { method } = request;
  const consulta = path.length === 1 && path[0] === "consulta" && method === "POST";
  if (!consulta && !vendaPermitida(method, path)) return fail(404);
  if (method !== "GET" && request.headers.get("origin") !== source.origin) return fail(403);

  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401);
  const session = await consultSession(token, backend, send);
  if (session.status !== "authenticated") {
    return fail(session.status === "unavailable" ? 503 : session.status === "forbidden" ? 403 : 401);
  }
  const { identity } = session;
  const filial = filialId.toLowerCase();
  const permitida = identity.perfil === "OPERACIONAL" ? identity.filialId?.toLowerCase() === filial
    : identity.perfil === "ADMINISTRADOR" && identity.filiaisAtivas?.some(item => item.id.toLowerCase() === filial);
  if (!permitida || !identity.empresaId) return fail(403);
  const posVenda = request.method === "POST" && (path[1] === "devolucoes" || path.includes("inspecoes"));
  if ((fila || path[3] === "decisao" || posVenda) && identity.perfil !== "ADMINISTRADOR") return fail(403);
  const base = resolveBackendBaseUrl(backend);
  if (!base) return fail(503);

  const headers = new Headers({ Cookie: SESSION_COOKIE + "=" + token });
  let body: string | undefined;
  let recurso = ["vendas", ...path].join("/");
  let query = "";
  if (fila || lista || historico) {
    const params = new URLSearchParams(source.searchParams);
    params.delete("filialId");
    query = params.toString();
  }
  let detalheProduto = false;
  if (method !== "GET") headers.set("Origin", source.origin);
  if (method === "DELETE") {
    const chave = request.headers.get("idempotency-key");
    const versao = request.headers.get("x-versao-esperada");
    if (!chave || !isUuid(chave) || !versao || !/^[1-9]\d{0,9}$/.test(versao)) return fail(400);
    headers.set("Idempotency-Key", chave);
    headers.set("X-Versao-Esperada", versao);
  } else if (method !== "GET") {
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return fail(400);
    const input = await readJsonBody(request, 20_000);
    if (!input || typeof input !== "object" || Array.isArray(input)) return fail(400);
    if (consulta) {
      const destino = destinoConsulta(input as Record<string, unknown>);
      if (!destino) return fail(400);
      recurso = destino.recurso;
      if (destino.body) {
        body = JSON.stringify(destino.body);
        headers.set("Content-Type", "application/json");
      } else {
        query = destino.query.toString();
      }
      detalheProduto = input && "tipo" in input && input.tipo === "produto";
    } else {
      if (path[1] === "cancelamento" && "caixaId" in input && identity.perfil !== "ADMINISTRADOR") return fail(403);
      body = JSON.stringify(input);
      headers.set("Content-Type", "application/json");
    }
  }
  const dest = new URL(["", "empresas", identity.empresaId, "filiais", filial, recurso].join("/"), base);
  dest.search = query;
  try {
    const response = await send(dest, {
      method: consulta && body === undefined ? "GET" : method, headers, body, cache: "no-store",
      redirect: "error", signal: AbortSignal.timeout(20_000),
    });
    const modulo = await relayModuleDisabled(response);
    if (modulo) return modulo;
    if (!response.ok) return fail([400, 401, 403, 404, 409, 429].includes(response.status) ? response.status : 503);
    const data = await response.json();
    if (detalheProduto) {
      const { id, nome, codigoBarras, precoVenda, controleEstoque } = data;
      return Response.json({ id, nome, codigoBarras, precoVenda, controleEstoque }, { headers: noStore });
    }
    return Response.json(data, { status: response.status, headers: noStore });
  } catch {
    return fail(503);
  }
}
