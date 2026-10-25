export const camposCsv = {
  id: "ID do produto",
  nome: "Nome",
  categoria: "Categoria",
  precoVenda: "Preço de venda",
  precoCusto: "Preço de custo",
  controleEstoque: "Controle de estoque",
  marca: "Marca",
  modelo: "Modelo",
  cor: "Cor",
  armazenamento: "Armazenamento",
  condicao: "Condição",
  bateria: "Bateria",
  garantia: "Garantia",
  codigoBarras: "Código de barras",
} as const;
export type CampoCsv = keyof typeof camposCsv;
export type ComandoImportacao = {
  csv: string;
  modo: "DEFINIDO" | "LIVRE";
  mapa?: Partial<Record<CampoCsv, string>>;
  revisao?: string;
};
type Base = {
  cabecalhos: string[];
  erros: { linha: number; motivo: string }[];
};
export type ResultadoImportacao = Base &
  (
    | { estado: "REJEITADA" | "MAPEAR" | "JA_IMPORTADA" }
    | {
        estado: "PREVIA";
        revisao: string;
        linhas: {
          linha: number;
          acao: "CRIAR" | "ATUALIZAR";
          nome: string;
          categoria: string | null;
          valores: Partial<Record<CampoCsv, string>>;
        }[];
        novasCategorias: string[];
      }
    | { estado: "IMPORTADA"; criados: number; atualizados: number }
  );
export const modeloCsv = "\uFEFF" + Object.keys(camposCsv).join(";") + "\r\n";

export function isResultadoImportacao(
  value: unknown,
): value is ResultadoImportacao {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  if (
    !Array.isArray(r.cabecalhos) ||
    r.cabecalhos.length > 100 ||
    !r.cabecalhos.every((c) => typeof c === "string") ||
    !Array.isArray(r.erros) ||
    r.erros.length > 501 ||
    !r.erros.every(
      (e) =>
        e &&
        Number.isInteger(e.linha) &&
        e.linha >= 0 &&
        typeof e.motivo === "string",
    )
  )
    return false;
  if (["REJEITADA", "MAPEAR", "JA_IMPORTADA"].includes(String(r.estado)))
    return true;
  if (r.estado === "IMPORTADA")
    return (
      Number.isInteger(r.criados) &&
      Number(r.criados) >= 0 &&
      Number.isInteger(r.atualizados) &&
      Number(r.atualizados) >= 0 &&
      Number(r.criados) + Number(r.atualizados) <= 500
    );
  return (
    r.estado === "PREVIA" &&
    typeof r.revisao === "string" &&
    /^[a-f0-9]{64}$/.test(r.revisao) &&
    Array.isArray(r.novasCategorias) &&
    r.novasCategorias.every((c) => typeof c === "string") &&
    Array.isArray(r.linhas) &&
    r.linhas.length > 0 &&
    r.linhas.length <= 500 &&
    r.linhas.every(
      (l) =>
        l &&
        Number.isInteger(l.linha) &&
        ["CRIAR", "ATUALIZAR"].includes(l.acao) &&
        typeof l.nome === "string" &&
        (l.categoria === null || typeof l.categoria === "string") &&
        l.valores &&
        typeof l.valores === "object" &&
        !Array.isArray(l.valores) &&
        Object.entries(l.valores).every(
          ([k, v]) => k in camposCsv && typeof v === "string",
        ),
    )
  );
}
