import {
  isFilialAuthorizationContext,
  isFiliaisAtivas,
  type FilialAtiva,
  type FilialAuthorizationContext,
} from "../model/filial-context.ts";

export class FilialContextRequestError extends Error {
  readonly kind: "unauthenticated" | "forbidden" | "invalid" | "unavailable";

  constructor(kind: FilialContextRequestError["kind"]) {
    super(kind);
    this.name = "FilialContextRequestError";
    this.kind = kind;
  }
}

function classify(response: Response): never {
  if (response.status === 401) throw new FilialContextRequestError("unauthenticated");
  if (response.status === 403 || response.status === 404) {
    throw new FilialContextRequestError("forbidden");
  }
  if (response.status === 400) throw new FilialContextRequestError("invalid");
  throw new FilialContextRequestError("unavailable");
}

async function getJson(
  path: string,
  request: typeof fetch,
  signal?: AbortSignal,
): Promise<unknown> {
  let response: Response;
  try {
    response = await request(path, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(5_000)])
        : AbortSignal.timeout(5_000),
    });
  } catch {
    throw new FilialContextRequestError("unavailable");
  }
  if (!response.ok) classify(response);
  try {
    return await response.json();
  } catch {
    throw new FilialContextRequestError("unavailable");
  }
}

export async function listarFiliaisAtivas(
  empresaId: string,
  signal?: AbortSignal,
  request: typeof fetch = fetch,
): Promise<readonly FilialAtiva[]> {
  const value = await getJson(
    `/api/empresa/empresas/${encodeURIComponent(empresaId)}/filiais`,
    request,
    signal,
  );
  if (!isFiliaisAtivas(value)) throw new FilialContextRequestError("unavailable");
  return value;
}

export async function validarFilialAtiva(
  empresaId: string,
  filialId: string,
  signal?: AbortSignal,
): Promise<FilialAuthorizationContext> {
  const value = await getJson(
    `/api/empresa/empresas/${encodeURIComponent(empresaId)}/filiais/${encodeURIComponent(filialId)}/contexto`,
    fetch,
    signal,
  );
  if (!isFilialAuthorizationContext(value) ||
    value.empresaId !== empresaId || value.filialId !== filialId) {
    throw new FilialContextRequestError("unavailable");
  }
  return value;
}
