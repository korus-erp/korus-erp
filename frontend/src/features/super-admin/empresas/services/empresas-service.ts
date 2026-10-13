import type { EmpresasPage, EmpresasQuery } from "../model/empresa-list-item";

export interface EmpresasService {
  list(query: EmpresasQuery, signal?: AbortSignal): Promise<EmpresasPage>;
}
