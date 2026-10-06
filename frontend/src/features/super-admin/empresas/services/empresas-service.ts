import type { EmpresaListItem } from "../model/empresa-list-item";

export type EmpresasListState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "success"; data: readonly EmpresaListItem[] };

export interface EmpresasService {
  list(): Promise<EmpresasListState>;
}
