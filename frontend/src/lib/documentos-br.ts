export function cpfValido(value: string): boolean {
  const d = value.replace(/\D/g, "");
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  for (const n of [9, 10]) { const sum = [...d.slice(0, n)].reduce((s, digit, i) => s + Number(digit) * (n + 1 - i), 0); if (Number(d[n]) !== ((sum * 10) % 11) % 10) return false; }
  return true;
}

export function normalizeCnpj(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase().replace(/[.\-/\s]/g, "");
  if (!/^[A-Z0-9]{12}[0-9]{2}$/.test(normalized) || new Set(normalized).size === 1) return null;
  const digit = (base: string, weights: number[]) => {
    const sum = [...base].reduce((total, character, index) => total + (character.charCodeAt(0) - 48) * weights[index], 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const firstWeights = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const first = digit(normalized.slice(0, 12), firstWeights);
  const second = digit(`${normalized.slice(0, 12)}${first}`, [6, ...firstWeights]);
  return normalized.slice(12) === `${first}${second}` ? normalized : null;
}
