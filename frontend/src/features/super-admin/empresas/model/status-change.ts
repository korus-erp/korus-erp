import { getTotalPages, type EmpresasQuery } from "./empresa-list-item.ts";

export type EmpresaStatusAction = "bloquear" | "desbloquear";

export function normalizeStatusJustification(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  const characters = Array.from(normalized);
  if (characters.length < 10 || characters.length > 500 ||
    characters.some((character) => {
      const point = character.codePointAt(0)!;
      return point >= 0xd800 && point <= 0xdfff;
    })) return null;
  return normalized;
}

export function queryAfterStatusChange(query: EmpresasQuery, total: number): EmpresasQuery {
  const lastPage = Math.max(1, getTotalPages(total, query.limite));
  return query.pagina > lastPage ? { ...query, pagina: lastPage } : query;
}

export function createStatusChangeLock() {
  let pending = false;
  return {
    acquire(): boolean {
      if (pending) return false;
      pending = true;
      return true;
    },
    release(): void {
      pending = false;
    },
    get pending(): boolean {
      return pending;
    },
  };
}
