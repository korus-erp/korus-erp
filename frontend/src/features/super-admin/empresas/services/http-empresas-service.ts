import { empresasSearchParams, isEmpresaListItem, isEmpresasPage } from "../model/empresa-list-item.ts";
import { normalizeStatusJustification, type EmpresaStatusAction } from "../model/status-change.ts";
import type { EmpresasService } from "./empresas-service";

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
};
