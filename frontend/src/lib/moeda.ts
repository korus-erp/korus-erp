/** Conversões de apresentação. Contratos financeiros permanecem strings decimais. */
export type AnaliseMoeda =
  | { estado: "vazio" }
  | { estado: "invalido" }
  | { estado: "valido"; decimal: string };

const CANONICO = /^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/;
const BRASILEIRO = /^(0|[1-9]\d*|[1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{1,2}))?$/;

export function moedaParaDecimal(entrada: string, maxInteiros = 9): AnaliseMoeda {
  const texto = entrada.trim().replace(/^R\$\s*/, "");
  if (!texto) return { estado: "vazio" };
  const br = BRASILEIRO.exec(texto);
  const canonical = br ? null : CANONICO.exec(texto);
  const match = br ?? canonical;
  if (!match) return { estado: "invalido" };
  const inteiro = match[1].replace(/\./g, "").replace(/^0+(?=\d)/, "");
  if (inteiro.length > maxInteiros) return { estado: "invalido" };
  return { estado: "valido", decimal: `${inteiro}.${(match[2] ?? "").padEnd(2, "0")}` };
}

export function formatarMoedaBRL(decimal: string): string {
  const match = CANONICO.exec(decimal);
  if (!match || match[1].length > 9) throw new Error("Valor monetário inválido.");
  const inteiro = match[1], centavos = (match[2] ?? "").padEnd(2, "0");
  return `R$ ${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${centavos}`;
}

/** Máscara progressiva em centavos, inclusive para valores colados. */
export function mascararEntradaMoedaBRL(entrada: string, maxInteiros = 9): string {
  const digitos = entrada.replace(/\D/g, "").slice(0, maxInteiros + 2);
  if (!digitos) return "";
  const centavos = digitos.padStart(3, "0");
  const inteiro = centavos.slice(0, -2).replace(/^0+(?=\d)/, "");
  return `R$ ${inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${centavos.slice(-2)}`;
}
