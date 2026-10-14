import type { EmpresaListItem, EmpresasPage, EmpresasQuery } from "../model/empresa-list-item";
import { queryAfterStatusChange, type EmpresaStatusAction } from "../model/status-change.ts";

export interface EmpresasService {
  list(query: EmpresasQuery, signal?: AbortSignal): Promise<EmpresasPage>;
  changeStatus(id: string, action: EmpresaStatusAction, justificativa: string): Promise<EmpresaListItem>;
}

export async function reloadEmpresasAfterStatusChange(
  list: EmpresasService["list"],
  query: EmpresasQuery,
): Promise<{ page: EmpresasPage; query: EmpresasQuery }> {
  const page = await list(query);
  return { page, query: queryAfterStatusChange(query, page.total) };
}
