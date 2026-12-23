import { consultSession, resolveBackendBaseUrl } from "../../../session/services/session-service";
import { readSessionToken, SESSION_COOKIE } from "../../../session/services/session-cookie";
import { readJsonBody } from "../../services/request-body";
import { isUuid } from "../../model/identifiers";
import { hasOnlySingleParams, relayModuleDisabled, validPaginationParams } from "../../services/empresa-get-relay";
import { cpfValido, situacoes, validarProposta, validarRecepcao, type PropostaInput, type Recepcao } from "../model/os";
import { caminhoCorrecaoPeca, comandosOs, type ComandoCorrecaoPeca } from "../model/operacao";

const fail = (status: number) => Response.json({ code: status === 409 ? "CONFLICT" : "REQUEST_FAILED" }, { status, headers: { "Cache-Control": "no-store" } });
type Target =
  | { kind: "lista" | "busca" }
  | { kind: "detalhe"; osId: string }
  | { kind: "caixas" }
  | { kind: "comando"; osId: string; comando: (typeof comandosOs)[number] }
  | { kind: "correcao-peca"; osId: string; comando: ComandoCorrecaoPeca["tipo"]; referenciaId: string }
  | { kind: "proposta"; osId: string }
  | { kind: "pecas"; osId: string }
  | { kind: "pagamentos"; osId: string };

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

function projetarEstorno(raw: unknown) {
  const estorno = record(raw);
  return {
    id: estorno.id,
    ocorridoEm: estorno.ocorridoEm,
    motivo: estorno.motivo,
    quantidade: estorno.quantidade,
    unidadesIds: estorno.unidadesIds,
    quantidadeDevolvida: estorno.quantidadeDevolvida,
    quantidadeInapta: estorno.quantidadeInapta,
    quantidadePendente: estorno.quantidadePendente,
    totalConferencias: estorno.totalConferencias,
    conferencias: Array.isArray(estorno.conferencias) ? estorno.conferencias.map(raw => {
      const conferencia = record(raw);
      return {
        id: conferencia.id,
        ocorridoEm: conferencia.ocorridoEm,
        quantidade: conferencia.quantidade,
        condicao: conferencia.condicao,
        unidadesIds: conferencia.unidadesIds,
        localId: conferencia.localId,
        observacao: conferencia.observacao,
      };
    }) : estorno.conferencias,
  };
}

function projetarPecas(value: unknown): unknown {
  const body = record(value);
  const itens = Array.isArray(body.itens) ? body.itens : [];
  return {
    itens: itens.map((raw) => {
      const item = record(raw);
      const uso = record(item.uso);
      const produto = record(item.produto);
      const local = record(item.local);
      return {
        usoId: uso.id,
        numeroVersao: uso.numeroVersao,
        ocorridoEm: uso.ocorridoEm,
        produtoNome: produto.nome,
        localDescricao: local.descricao,
        quantidadeAplicada: item.quantidadeAplicada,
        quantidadeEstornada: item.quantidadeEstornada,
        quantidadeDevolvida: item.quantidadeDevolvida,
        quantidadeInapta: item.quantidadeInapta,
        quantidadePendente: item.quantidadePendente,
        ...(item.estornos === undefined ? {} : { historico: {
          produtoId: uso.produtoId,
          unidadesIds: uso.unidadesIds,
          totalEstornos: item.totalEstornos,
          estornos: Array.isArray(item.estornos) ? item.estornos.map(projetarEstorno) : item.estornos,
        } }),
      };
    }),
    resumo: body.resumo,
    total: body.total,
    pagina: body.pagina,
    limite: body.limite,
    limiteHistorico: body.limiteHistorico,
  };
}

function projetarPagamentos(value: unknown, administrador: boolean): unknown {
  const body = record(value);
  const pagamentos = Array.isArray(body.pagamentos) ? body.pagamentos : [];
  return {
    pagamentos: pagamentos.map((raw) => {
      const pagamento = record(raw);
      return {
        ...(administrador && pagamento.id !== undefined ? { id: pagamento.id } : {}),
        meio: pagamento.meio,
        valor: pagamento.valor,
        ocorridoEm: pagamento.ocorridoEm,
        ...(pagamento.caixaId !== undefined ? { caixaId: pagamento.caixaId } : {}),
      };
    }),
    valorTotal: body.valorTotal,
    totalPago: body.totalPago,
    saldoRestante: body.saldoRestante,
    ...(body.valorADevolver !== undefined ? { valorADevolver: body.valorADevolver } : {}),
    ...(body.taxaDevida !== undefined ? { taxaDevida: body.taxaDevida } : {}),
    ...(body.valorServico !== undefined ? { valorServico: body.valorServico } : {}),
    ...(body.limiteServicoRecusa !== undefined ? { limiteServicoRecusa: body.limiteServicoRecusa } : {}),
    ...(body.pendenteDiscriminacao !== undefined ? { pendenteDiscriminacao: body.pendenteDiscriminacao } : {}),
  };
}

export async function relayOs(request: Request, backendUrl: string | undefined, target: Target, backendRequest: typeof fetch = fetch): Promise<Response> {
  const source = new URL(request.url), params = source.searchParams;
  if (request.method !== "GET" && request.method !== "POST") return fail(405);
  const read = request.method === "GET";
  const osId = "osId" in target ? target.osId : undefined;
  const operation = target.kind === "comando";
  const correcao = target.kind === "correcao-peca";
  const busca = target.kind === "busca";
  if (operation && !comandosOs.includes(target.comando)) return fail(404);
  const postOnly = target.kind === "proposta" || operation || correcao || busca;
  const readOnly = target.kind === "pecas" || target.kind === "pagamentos" || target.kind === "caixas";
  if (!read && !(target.kind === "lista" || postOnly)) return fail(405);
  if (postOnly && read) return fail(405);
  if (readOnly && !read) return fail(405);
  if (osId && !isUuid(osId)) return fail(400);
  if (correcao && !isUuid(target.referenciaId)) return fail(400);
  if (!osId && target.kind !== "lista" && target.kind !== "caixas" && !busca) return fail(400);
  const allowed = target.kind === "caixas" ? ["filialId", "estado"] : target.kind === "lista"
    ? read ? ["filialId", "pagina", "limite", "situacao"] : ["filialId"]
    : target.kind === "pecas"
      ? ["filialId", "pagina", "limite", "limiteHistorico"]
      : ["filialId"];
  if (!hasOnlySingleParams(params, allowed) || !validPaginationParams(params)) return fail(400);
  if (params.has("limiteHistorico")) {
    const limiteHistorico = params.get("limiteHistorico") ?? "";
    if (!/^[1-9]\d*$/.test(limiteHistorico) || Number(limiteHistorico) > 100) return fail(400);
  }
  const filialId = params.get("filialId");
  if (params.has("filialId") && (!filialId || !isUuid(filialId))) return fail(400);
  if (readOnly && !filialId) return fail(400);
  if (target.kind === "caixas" && params.get("estado") !== "ABERTO") return fail(400);
  if (params.has("situacao") && !situacoes.includes(params.get("situacao") as (typeof situacoes)[number])) return fail(400);
  if (!read && request.headers.get("origin") !== source.origin) return fail(403);
  if (!read && request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return fail(400);
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return fail(401);
  const session = await consultSession(token, backendUrl, backendRequest);
  if (session.status !== "authenticated") return fail(session.status === "unavailable" ? 503 : 401);
  const identity = session.identity;
  if (identity.perfil === "SUPER_ADMIN" || !identity.empresaId || (!read && !busca && !filialId)) return fail(403);
  if ((correcao || (operation && ["tecnico", "garantia/decisao"].includes(target.comando))) && identity.perfil !== "ADMINISTRADOR") return fail(403);
  if (identity.perfil === "OPERACIONAL" && (!filialId || identity.filialId?.toLowerCase() !== filialId.toLowerCase())) return fail(403);
  if (identity.perfil === "ADMINISTRADOR" && filialId && (!identity.filiaisAtivas || !identity.filiaisAtivas.some(f => f.id.toLowerCase() === filialId.toLowerCase()))) return fail(403);
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503);
  const suffix = correcao ? `/${caminhoCorrecaoPeca(target.comando, target.referenciaId)}` : operation ? `/${target.comando}` : target.kind === "proposta" ? "/propostas" : target.kind === "pecas" ? "/pecas" : target.kind === "pagamentos" ? "/pagamentos" : busca ? "/busca" : "";
  const path = `/empresas/${identity.empresaId}${filialId ? `/filiais/${filialId}` : ""}/${target.kind === "caixas" ? "caixas" : "ordens-servico"}${osId ? `/${osId}` : ""}${suffix}`;
  const dest = new URL(path, base);
  params.delete("filialId");
  dest.search = params.toString();
  let body: unknown;
  if (!read) {
    body = await readJsonBody(request, 20_000);
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400);
    const command = body as Record<string, unknown>;
    if (busca) {
      const filtros = new URLSearchParams();
      for (const [campo, valor] of Object.entries(command)) {
        if (typeof valor !== "string") return fail(400);
        filtros.set(campo, valor);
      }
      if (!hasOnlySingleParams(filtros, ["pagina", "limite", "situacao", "cpf", "busca"]) || !validPaginationParams(filtros)) return fail(400);
      if (filtros.has("situacao") && !situacoes.includes(filtros.get("situacao") as (typeof situacoes)[number])) return fail(400);
      if (filtros.has("cpf") && !cpfValido(filtros.get("cpf") ?? "")) return fail(400);
      if (filtros.has("busca") && (!filtros.get("busca")?.trim() || (filtros.get("busca")?.trim().length ?? 0) > 100)) return fail(400);
    } else {
      const idempotent = !operation || ["pagamentos", "pecas", "retirada", "execucao/concluir", "decisoes/presencial", "garantia/decisao", "financeiro/eventos"].includes(target.comando);
      if (idempotent && (typeof command.chaveIdempotencia !== "string" || !isUuid(command.chaveIdempotencia))) return fail(400);
      try { if (!operation && !correcao && (target.kind === "proposta" ? validarProposta(body as PropostaInput) : validarRecepcao(body as Recepcao))) return fail(400); }
      catch { return fail(400); }
    }
  }
  try {
    const response = await backendRequest(dest, { method: request.method, headers: { Cookie: `${SESSION_COOKIE}=${token}`, ...(!read ? { Origin: source.origin, "Content-Type": "application/json" } : {}) }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000), ...(!read ? { body: JSON.stringify(body) } : {}) });
    const modulo = await relayModuleDisabled(response);
    if (modulo) return modulo;
    if (!response.ok) return fail([400, 401, 403, 404, 409].includes(response.status) ? response.status : 503);
    const payload = await response.json();
    const projected = target.kind === "pecas" ? projetarPecas(payload) : target.kind === "pagamentos" ? projetarPagamentos(payload, identity.perfil === "ADMINISTRADOR") : payload;
    return Response.json(projected, { status: response.status, headers: { "Cache-Control": "no-store" } });
  } catch { return fail(503); }
}
