import { isUuid } from "../../model/identifiers.ts";
import {
  historicoPublico,
  isHistoricoBloqueios,
  type HistoricoBloqueios,
} from "../model/historico-bloqueios.ts";
import {
  isOperacionaisPage,
  isOperacional,
  normalizarCadastro,
  normalizarJustificativa,
  type AcaoAcessoOperacional,
  operacionaisSearchParams,
  operacionalPublico,
  type CadastroOperacional,
  type Operacional,
  type OperacionaisQuery,
  type OperacionaisPage,
} from "../model/operacional.ts";

export class OperacionalRequestError extends Error {
  constructor(
    readonly kind:
      | "invalid"
      | "unauthenticated"
      | "forbidden"
      | "not-found"
      | "conflict"
      | "unavailable",
  ) {
    super(kind);
    this.name = "OperacionalRequestError";
  }
}
export async function alterarAcessoOperacional(
  empresaId: string,
  filialId: string,
  usuarioId: string,
  acao: AcaoAcessoOperacional,
  justificativa: string,
  request: typeof fetch = fetch,
): Promise<Operacional> {
  const body = normalizarJustificativa({ justificativa });
  if (!body || (acao !== "bloquear" && acao !== "desbloquear"))
    throw new OperacionalRequestError("invalid");
  const value = usuarioNoEscopo(
    await json(
      `${path(empresaId, filialId, usuarioId)}/${acao}`,
      "POST",
      200,
      body,
      undefined,
      request,
    ),
    empresaId,
    filialId,
    usuarioId,
  );
  if (value.estado !== (acao === "bloquear" ? "BLOQUEADA" : "ATIVA"))
    throw new OperacionalRequestError("unavailable");
  return value;
}
function fail(status: number): never {
  const kinds = {
    400: "invalid",
    401: "unauthenticated",
    403: "forbidden",
    404: "not-found",
    409: "conflict",
  } as const;
  throw new OperacionalRequestError(
    kinds[status as keyof typeof kinds] ?? "unavailable",
  );
}
async function json(
  path: string,
  method: "GET" | "POST" | "PATCH",
  expected: number,
  body: unknown,
  signal: AbortSignal | undefined,
  request: typeof fetch,
): Promise<unknown> {
  let response: Response;
  try {
    response = await request(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      ...(body === undefined
        ? {}
        : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(5_000)])
        : AbortSignal.timeout(5_000),
    });
  } catch {
    throw new OperacionalRequestError("unavailable");
  }
  if (response.status !== expected) fail(response.status);
  try {
    return await response.json();
  } catch {
    throw new OperacionalRequestError("unavailable");
  }
}
function path(empresaId: string, filialId: string | null, usuarioId?: string) {
  if (
    !isUuid(empresaId) ||
    (filialId !== null && !isUuid(filialId)) ||
    (usuarioId !== undefined && (!filialId || !isUuid(usuarioId)))
  )
    throw new OperacionalRequestError("invalid");
  return `/api/empresa/empresas/${empresaId}${filialId ? `/filiais/${filialId}` : ""}/usuarios${usuarioId ? `/${usuarioId}` : ""}`;
}
function usuarioNoEscopo(
  value: unknown,
  empresaId: string,
  filialId: string | null,
  id?: string,
): Operacional {
  if (
    !isOperacional(value) ||
    value.empresaId !== empresaId ||
    (filialId && value.filialId !== filialId) ||
    (id && value.id !== id)
  )
    throw new OperacionalRequestError("unavailable");
  return operacionalPublico(value);
}
export async function listarOperacionais(
  empresaId: string,
  filialId: string | null,
  query: OperacionaisQuery,
  signal?: AbortSignal,
  request: typeof fetch = fetch,
): Promise<OperacionaisPage> {
  const value = await json(
    `${path(empresaId, filialId)}?${operacionaisSearchParams(query)}`,
    "GET",
    200,
    undefined,
    signal,
    request,
  );
  if (
    !isOperacionaisPage(value) ||
    value.pagina !== query.pagina ||
    value.limite !== query.limite
  )
    throw new OperacionalRequestError("unavailable");
  return {
    total: value.total,
    pagina: value.pagina,
    limite: value.limite,
    itens: value.itens.map((item) =>
      usuarioNoEscopo(item, empresaId, filialId),
    ),
  };
}
export async function consultarOperacional(
  empresaId: string,
  filialId: string,
  id: string,
  signal?: AbortSignal,
  request: typeof fetch = fetch,
): Promise<Operacional> {
  return usuarioNoEscopo(
    await json(
      path(empresaId, filialId, id),
      "GET",
      200,
      undefined,
      signal,
      request,
    ),
    empresaId,
    filialId,
    id,
  );
}
export async function listarHistoricoBloqueios(
  empresaId: string,
  filialId: string,
  usuarioId: string,
  pagina: number,
  signal?: AbortSignal,
  request: typeof fetch = fetch,
): Promise<HistoricoBloqueios> {
  const value = await json(
    `${path(empresaId, filialId, usuarioId)}/historico-bloqueios?pagina=${pagina}&limite=20`,
    "GET",
    200,
    undefined,
    signal,
    request,
  );
  if (
    !isHistoricoBloqueios(value) ||
    value.empresaId !== empresaId ||
    value.filialId !== filialId ||
    value.usuarioId !== usuarioId ||
    value.pagina !== pagina ||
    value.limite !== 20
  )
    throw new OperacionalRequestError("unavailable");
  return historicoPublico(value);
}
export async function salvarOperacional(
  empresaId: string,
  filialId: string,
  id: string | null,
  input: CadastroOperacional,
  request: typeof fetch = fetch,
): Promise<Operacional> {
  const body = normalizarCadastro(input);
  if (!body) throw new OperacionalRequestError("invalid");
  return usuarioNoEscopo(
    await json(
      path(empresaId, filialId, id ?? undefined),
      id ? "PATCH" : "POST",
      id ? 200 : 201,
      body,
      undefined,
      request,
    ),
    empresaId,
    filialId,
    id ?? undefined,
  );
}
export async function transferirOperacional(
  empresaId: string,
  filialId: string,
  usuario: Operacional,
  filialDestinoId: string,
  request: typeof fetch = fetch,
): Promise<Operacional> {
  if (!isUuid(filialDestinoId) || filialDestinoId === usuario.filialId)
    throw new OperacionalRequestError("invalid");
  return usuarioNoEscopo(
    await json(
      `${path(empresaId, filialId, usuario.id)}/transferencia`,
      "POST",
      200,
      { filialDestinoId },
      undefined,
      request,
    ),
    empresaId,
    filialDestinoId,
    usuario.id,
  );
}
export async function solicitarConviteOperacional(
  empresaId: string,
  filialId: string,
  usuarioId: string,
  request: typeof fetch = fetch,
): Promise<void> {
  const value = await json(
    `${path(empresaId, filialId, usuarioId)}/convite`,
    "POST",
    202,
    undefined,
    undefined,
    request,
  );
  if (
    !value ||
    typeof value !== "object" ||
    !("estado" in value) ||
    value.estado !== "SOLICITADO"
  )
    throw new OperacionalRequestError("unavailable");
}
