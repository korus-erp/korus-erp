import { cpfValido, normalizeCnpj } from "@/lib/documentos-br";

export function documentoClienteValido(valor: string): boolean {
  if (/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(valor)) return cpfValido(valor);
  return normalizeCnpj(valor) !== null;
}
