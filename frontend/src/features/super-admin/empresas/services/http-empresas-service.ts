import { empresasSearchParams, isEmpresaListItem, isEmpresasPage } from "../model/empresa-list-item.ts";
import { normalizeStatusJustification, type EmpresaStatusAction } from "../model/status-change.ts";
import type { EmpresasService } from "./empresas-service";
import { isEmpresaCriada, normalizeCadastro, normalizeCompany } from "../model/empresa-cadastro.ts";
import type { EmpresaListItem } from "../model/empresa-list-item.ts";

export class EmpresasRequestError extends Error {
  readonly kind: "unauthenticated" | "forbidden" | "invalid-query" | "invalid-request" | "not-found" | "conflict" | "unavailable";

  constructor(kind: EmpresasRequestError["kind"]) {
    super(kind);
    this.name = "EmpresasRequestError";
    this.kind = kind;
  }
}

export async function listEmpresas(
  query: Parameters<EmpresasService["list"]>[0],
  signal?: AbortSignal,
  request: typeof fetch = fetch,
): ReturnType<EmpresasService["list"]> {
  let response: Response;
  try {
    response = await request(`/api/super-admin/empresas?${empresasSearchParams(query)}`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
  } catch {
    throw new EmpresasRequestError("unavailable");
  }
  if (response.status === 401) throw new EmpresasRequestError("unauthenticated");
  if (response.status === 403) throw new EmpresasRequestError("forbidden");
  if (response.status === 400) throw new EmpresasRequestError("invalid-query");
  if (!response.ok) throw new EmpresasRequestError("unavailable");
  try {
    const page: unknown = await response.json();
    if (!isEmpresasPage(page)) throw new Error("Invalid response");
    return page;
  } catch {
    throw new EmpresasRequestError("unavailable");
  }
}

export async function changeEmpresaStatus(
  id: string,
  action: EmpresaStatusAction,
  justificativa: string,
  request: typeof fetch = fetch,
): ReturnType<EmpresasService["changeStatus"]> {
  const normalized = normalizeStatusJustification(justificativa);
  if (!normalized) throw new EmpresasRequestError("invalid-query");
  let response: Response;
  try {
    response = await request(`/api/super-admin/empresas/${encodeURIComponent(id)}/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ justificativa: normalized }),
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw new EmpresasRequestError("unavailable");
  }
  if (response.status === 400) throw new EmpresasRequestError("invalid-request");
  if (response.status === 401) throw new EmpresasRequestError("unauthenticated");
  if (response.status === 403) throw new EmpresasRequestError("forbidden");
  if (response.status === 404) throw new EmpresasRequestError("not-found");
  if (response.status === 409) throw new EmpresasRequestError("conflict");
  if (response.status !== 201) throw new EmpresasRequestError("unavailable");
  try {
    const company: unknown = await response.json();
    if (!isEmpresaListItem(company) || company.id !== id ||
      company.status !== (action === "bloquear" ? "BLOQUEADA" : "ATIVA")) {
      throw new Error("Invalid response");
    }
    return company;
  } catch {
    throw new EmpresasRequestError("unavailable");
  }
}

export const httpEmpresasService: EmpresasService = {
  list: listEmpresas,
  changeStatus: changeEmpresaStatus,
  create: createEmpresa,
  get: getEmpresa,
  edit: editEmpresa,
};

function classify(status: number): never {
  if (status === 400) throw new EmpresasRequestError("invalid-request");
  if (status === 401) throw new EmpresasRequestError("unauthenticated");
  if (status === 403) throw new EmpresasRequestError("forbidden");
  if (status === 404) throw new EmpresasRequestError("not-found");
  if (status === 409) throw new EmpresasRequestError("conflict");
  throw new EmpresasRequestError("unavailable");
}

async function companyRequest<T extends EmpresaListItem>(
  path: string, method: "POST" | "GET" | "PATCH", expected: number,
  body: unknown, id: string | undefined, signal: AbortSignal | undefined, request: typeof fetch,
  isExpected: (value: unknown) => value is T,
): Promise<T> {
  let response: Response;
  try {
    response = await request(path, {
      method,
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      credentials: "same-origin", cache: "no-store",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5_000)]) : AbortSignal.timeout(5_000),
    });
  } catch { throw new EmpresasRequestError("unavailable"); }
  if (response.status !== expected) classify(response.status);
  try {
    const data: unknown = await response.json();
    if (!isExpected(data) || (id && data.id !== id)) throw Error("Invalid response");
    return data;
  } catch { throw new EmpresasRequestError("unavailable"); }
}

export function createEmpresa(input: Parameters<EmpresasService["create"]>[0], request: typeof fetch = fetch) {
  const body = normalizeCadastro(input);
  if (!body) throw new EmpresasRequestError("invalid-request");
  return companyRequest("/api/super-admin/empresas", "POST", 201, body, undefined, undefined, request, isEmpresaCriada);
}

export function getEmpresa(id: string, signal?: AbortSignal, request: typeof fetch = fetch) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new EmpresasRequestError("invalid-request");
  return companyRequest(`/api/super-admin/empresas/${id}`, "GET", 200, undefined, id, signal, request, isEmpresaListItem);
}

export function editEmpresa(id: string, patch: Parameters<EmpresasService["edit"]>[1], request: typeof fetch = fetch) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new EmpresasRequestError("invalid-request");
  const body = normalizeCompany(patch, true);
  if (!body) throw new EmpresasRequestError("invalid-request");
  return companyRequest(`/api/super-admin/empresas/${id}`, "PATCH", 200, body, id, undefined, request, isEmpresaListItem);
}
