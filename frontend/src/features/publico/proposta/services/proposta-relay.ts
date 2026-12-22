import { lerTemaPublicado, versaoPublicada } from "@/config/white-label";
import { respostaMidia } from "@/lib/brand-media";
import { resolveBackendBaseUrl } from "@/features/session/services/session-service";
import { isPropostaPublica, isResultadoDecisao } from "../model/proposta";

const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const fail = (status: number) => Response.json({ code: status === 409 ? "CONFLICT" : "REQUEST_FAILED" }, { status, headers });

export async function relayProposta(request: Request, backendUrl: string | undefined, backendRequest: typeof fetch = fetch): Promise<Response> {
  const source = new URL(request.url);
  if (source.search || source.hash || !["GET", "POST"].includes(request.method)) return fail(400);
  const token = request.headers.get("x-os-token");
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return fail(404);
  const post = request.method === "POST";
  if (post && request.headers.get("origin") !== source.origin) return fail(403);
  if (post && request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return fail(400);
  let command: { chaveIdempotencia: string; numeroVersao: number; tipo: "AUTORIZADA" | "RECUSADA" } | undefined;
  if (post) {
    try {
      const raw = await request.text();
      if (raw.length > 500) return fail(400);
      const body: unknown = JSON.parse(raw);
      if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400);
      const value = body as Record<string, unknown>;
      if (Object.keys(value).length !== 3 || !Object.keys(value).every(key => ["chaveIdempotencia", "numeroVersao", "tipo"].includes(key))
        || typeof value.chaveIdempotencia !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.chaveIdempotencia)
        || !Number.isSafeInteger(value.numeroVersao) || (value.numeroVersao as number) < 1 || (value.numeroVersao as number) > 2_147_483_647
        || (value.tipo !== "AUTORIZADA" && value.tipo !== "RECUSADA")) return fail(400);
      command = value as typeof command;
    } catch { return fail(400); }
  }
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503);
  try {
    const response = await backendRequest(new URL(`/publico/ordens-servico/proposta${post ? "/decisao" : ""}`, base), {
      method: request.method,
      headers: { "X-OS-Token": token, ...(post ? { Origin: source.origin, "Content-Type": "application/json" } : {}) },
      ...(post ? { body: JSON.stringify(command) } : {}),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) return fail(response.status === 409 && post ? 409 : response.status === 404 ? 404 : response.status === 400 && post ? 400 : 503);
    if (response.status !== (post ? 201 : 200)) return fail(503);
    const value: unknown = await response.json();
    if (post) {
      if (!isResultadoDecisao(value)) return fail(503);
      const result = value;
      return Response.json({ decisaoId: result.decisaoId, numeroVersao: result.numeroVersao, situacao: result.situacao, repetido: result.repetido }, { status: 201, headers });
    }
    if (!isPropostaPublica(value)) return fail(503);
    const proposal = value;
    const temaPublicado = lerTemaPublicado(proposal.temaPublicado);
    return Response.json({
      propostaId: proposal.propostaId, numeroVersao: proposal.numeroVersao, tipo: proposal.tipo,
      diagnostico: proposal.diagnostico, itens: proposal.itens.map(item => ({ descricao: item.descricao, quantidade: item.quantidade, valorUnitario: item.valorUnitario })),
      valorTotal: proposal.valorTotal, condicoes: proposal.condicoes, condicoesGarantia: proposal.condicoesGarantia,
      ...(proposal.taxaDiagnostico !== undefined ? { taxaDiagnostico: proposal.taxaDiagnostico } : {}),
      terceirizacoes: proposal.terceirizacoes.map(item => ({ id: item.id, escopo: item.escopo, prestadorAcordado: item.prestadorAcordado })),
      expiraEm: proposal.expiraEm,
      ...(temaPublicado && { temaPublicado: { ...temaPublicado, temFavicon: false } }),
    }, { headers });
  } catch { return fail(503); }
}

export async function relayLogoProposta(request: Request, backendUrl: string | undefined, backendRequest: typeof fetch = fetch) {
  const source = new URL(request.url);
  const versao = source.searchParams.get("versao");
  const token = request.headers.get("x-os-token");
  if (source.searchParams.size !== 1 || !versao || !versaoPublicada(versao) ||
      !token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return fail(404);
  const base = resolveBackendBaseUrl(backendUrl);
  if (!base) return fail(503);
  const destino = new URL("/publico/ordens-servico/proposta/logo", base);
  destino.searchParams.set("versao", versao);
  try {
    const response = await backendRequest(destino, {
      headers: { "X-OS-Token": token }, cache: "no-store", redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]),
    });
    return await respostaMidia(response) ?? fail(response.status === 404 ? 404 : 503);
  } catch { return fail(503); }
}
