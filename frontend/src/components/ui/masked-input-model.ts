export type MaskKind = "cpf" | "cnpj" | "phone";

export function maskRaw(value: string, kind: MaskKind): string {
  if (kind === "cnpj") return value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 14);
  return value.replace(/\D/g, "").slice(0, 11);
}

export function formatMask(value: string, kind: MaskKind): string {
  const raw = maskRaw(value, kind);
  if (kind === "cpf") return raw.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, "$1-$2");
  if (kind === "cnpj") return raw.replace(/^(.{2})(.)/, "$1.$2").replace(/^(.{2}\..{3})(.)/, "$1.$2").replace(/^(.{2}\..{3}\..{3})(.)/, "$1/$2").replace(/^(.{2}\..{3}\..{3}\/.{4})(.)/, "$1-$2");
  const area = raw.slice(0, 2);
  const rest = raw.slice(2);
  if (raw.length <= 2) return raw.length === 2 ? `(${area})` : raw ? `(${raw}` : "";
  const split = raw.length > 10 ? 5 : 4;
  return `(${area}) ${rest.slice(0, split)}${rest.length > split ? `-${rest.slice(split)}` : ""}`;
}
