import {
  isAdministrador, isAdministradorCriado, isAdministradoresPage, isUuid,
  normalizeCadastroAdministrador, sameUuid,
  type Administrador, type AdministradorCriado, type AdministradoresPage, type CadastroAdministrador,
} from "../model/administrador.ts";

export class AdministradoresRequestError extends Error {
  readonly kind: "invalid" | "unauthenticated" | "forbidden" | "not-found" | "conflict" | "unavailable";
  constructor(kind: AdministradoresRequestError["kind"]) {
    super(kind);
    this.name = "AdministradoresRequestError";
    this.kind = kind;
  }
}

function fail(status: number): never {
  if (status === 400) throw new AdministradoresRequestError("invalid");
  if (status === 401) throw new AdministradoresRequestError("unauthenticated");
  if (status === 403) throw new AdministradoresRequestError("forbidden");
  if (status === 404) throw new AdministradoresRequestError("not-found");
  if (status === 409) throw new AdministradoresRequestError("conflict");
  throw new AdministradoresRequestError("unavailable");
}

async function requestJson(path: string, method: "GET" | "POST", expected: number, body?: CadastroAdministrador,
  signal?: AbortSignal, request: typeof fetch = fetch): Promise<unknown> {
  let response: Response;
  try {
    response = await request(path, {
      method,
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      credentials: "same-origin", cache: "no-store",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5_000)]) : AbortSignal.timeout(5_000),
    });
  } catch { throw new AdministradoresRequestError("unavailable"); }
  if (response.status !== expected) fail(response.status);
  try { return await response.json() as unknown; }
  catch { throw new AdministradoresRequestError("unavailable"); }
}

export const administradoresService = {
  async list(empresaId: string, pagina: number, limite = 20, signal?: AbortSignal,
    request: typeof fetch = fetch): Promise<AdministradoresPage> {
    if (!isUuid(empresaId) || !Number.isInteger(pagina) || pagina < 1 || pagina > 100000 ||
      !Number.isInteger(limite) || limite < 1 || limite > 100) throw new AdministradoresRequestError("invalid");
    const result = await requestJson(
      `/api/super-admin/empresas/${empresaId}/administradores?pagina=${pagina}&limite=${limite}`,
      "GET", 200, undefined, signal, request,
    );
    if (!isAdministradoresPage(result) || result.pagina !== pagina || result.limite !== limite ||
      result.itens.some((item) => !sameUuid(item.empresaId, empresaId))) throw new AdministradoresRequestError("unavailable");
    return result;
  },
  async get(empresaId: string, usuarioId: string, signal?: AbortSignal,
    request: typeof fetch = fetch): Promise<Administrador> {
    if (!isUuid(empresaId) || !isUuid(usuarioId)) throw new AdministradoresRequestError("invalid");
    const result = await requestJson(
      `/api/super-admin/empresas/${empresaId}/administradores/${usuarioId}`,
      "GET", 200, undefined, signal, request,
    );
    if (!isAdministrador(result) || !sameUuid(result.id, usuarioId) || !sameUuid(result.empresaId, empresaId))
      throw new AdministradoresRequestError("unavailable");
    return result;
  },
  async create(empresaId: string, input: CadastroAdministrador,
    request: typeof fetch = fetch): Promise<AdministradorCriado> {
    if (!isUuid(empresaId)) throw new AdministradoresRequestError("invalid");
    const body = normalizeCadastroAdministrador(input);
    if (!body) throw new AdministradoresRequestError("invalid");
    const result = await requestJson(
      `/api/super-admin/empresas/${empresaId}/administradores`, "POST", 201, body, undefined, request,
    );
    if (!isAdministradorCriado(result) || !sameUuid(result.empresaId, empresaId))
      throw new AdministradoresRequestError("unavailable");
    return result;
  },
};
