import { isUuid } from "../../model/identifiers.ts";

export type UnidadeFisica = {
  id: string; empresaId: string; filialId: string; produtoId: string;
  imeis: string[]; createdAt: string;
};
export type UnidadesPage = { itens: UnidadeFisica[]; total: number; pagina: number; limite: number };
export type UnidadeInput = { produtoId: string; imeis: string[] };

export function isImei(value: string): boolean {
  if (!/^[0-9]{15}$/.test(value)) return false;
  let soma = 0;
  for (let i = 0; i < value.length; i++) {
    let digito = Number(value[i]);
    if (i % 2 === 1) {
      digito *= 2;
      if (digito > 9) digito -= 9;
    }
    soma += digito;
  }
  return soma % 10 === 0;
}

export function normalizeUnidadeInput(value: unknown): UnidadeInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some((key) => key !== "produtoId" && key !== "imeis") ||
    typeof input.produtoId !== "string" || !isUuid(input.produtoId)) return null;
  const imeis = input.imeis === undefined ? [] : input.imeis;
  if (!Array.isArray(imeis) || imeis.some((imei) => typeof imei !== "string" || !isImei(imei.trim()))) return null;
  const normalized = imeis.map((imei: string) => imei.trim());
  if (new Set(normalized).size !== normalized.length) return null;
  return { produtoId: input.produtoId, imeis: normalized };
}

export function isUnidadeFisica(value: unknown): value is UnidadeFisica {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return [item.id, item.empresaId, item.filialId, item.produtoId].every((id) => typeof id === "string" && isUuid(id)) &&
    Array.isArray(item.imeis) && item.imeis.every((imei) => typeof imei === "string" && isImei(imei)) &&
    new Set(item.imeis).size === item.imeis.length && typeof item.createdAt === "string" && !Number.isNaN(Date.parse(item.createdAt));
}

export function isUnidadesPage(value: unknown): value is UnidadesPage {
  if (!value || typeof value !== "object") return false;
  const page = value as Record<string, unknown>;
  return Array.isArray(page.itens) && page.itens.every(isUnidadeFisica) &&
    Number.isSafeInteger(page.total) && Number(page.total) >= 0 &&
    Number.isSafeInteger(page.pagina) && Number(page.pagina) >= 1 &&
    Number.isSafeInteger(page.limite) && Number(page.limite) >= 1 && Number(page.limite) <= 100;
}
