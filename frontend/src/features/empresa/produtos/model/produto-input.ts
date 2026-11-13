import { isUuid } from "../../model/identifiers.ts";
import { formatarMoedaBRL, moedaParaDecimal } from "../../../../lib/moeda.ts";
import type { ControleEstoque, Produto, ProdutoCondicao } from "./produto.ts";

export const atributosProduto = ["marca", "modelo", "cor", "armazenamento", "bateria", "garantia", "codigoBarras"] as const;
export type ProdutoInput = {
  nome: string;
  categoriaId: string;
  precoVenda: string;
  controleEstoque?: ControleEstoque;
  precoCusto?: string | null;
  condicao?: ProdutoCondicao | null;
} & Partial<Record<typeof atributosProduto[number], string | null>>;

export function normalizeProdutoInput(value: unknown, parcial = false): ProdutoInput | Partial<ProdutoInput> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const allowed = ["nome", "categoriaId", "precoVenda", "precoCusto", "condicao", ...atributosProduto, ...(!parcial ? ["controleEstoque"] : [])];
  if (!Object.keys(input).length || Object.keys(input).some((key) => !allowed.includes(key))) return null;
  const result: Record<string, unknown> = {};
  if (!parcial) {
    if (input.controleEstoque !== "QUANTIDADE" && input.controleEstoque !== "UNIDADES") return null;
    result.controleEstoque = input.controleEstoque;
  }
  for (const field of ["nome", "categoriaId", "precoVenda"] as const) {
    if (!(field in input)) {
      if (!parcial) return null;
      continue;
    }
    if (typeof input[field] !== "string" || !input[field].trim()) return null;
    result[field] = input[field].trim();
  }
  if (result.categoriaId !== undefined && !isUuid(String(result.categoriaId))) return null;
  for (const field of atributosProduto) {
    if (!(field in input)) continue;
    const value = input[field];
    if (value !== null && (typeof value !== "string" || !value.trim() ||
      ((field === "bateria" || field === "garantia") && value.trim().length > 100))) return null;
    result[field] = typeof value === "string" ? value.trim() : null;
  }
  if ("precoCusto" in input) result.precoCusto = input.precoCusto;
  for (const field of ["precoVenda", "precoCusto"] as const) {
    if (!(field in result) || (field === "precoCusto" && result[field] === null)) continue;
    const value = result[field];
    if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(value.trim())) return null;
    result[field] = value.trim();
  }
  if ("condicao" in input) {
    if (input.condicao !== null && input.condicao !== "NOVO" && input.condicao !== "SEMINOVO") return null;
    result.condicao = input.condicao;
  }
  return result as ProdutoInput | Partial<ProdutoInput>;
}

export type ProdutoForm = Record<"nome" | "categoriaId" | "precoVenda" | "precoCusto" | "condicao" | "controleEstoque" | typeof atributosProduto[number], string>;

export function produtoForm(produto?: Produto): ProdutoForm {
  return {
    nome: produto?.nome ?? "", categoriaId: produto?.categoriaId ?? "",
    controleEstoque: produto?.controleEstoque ?? "",
    precoVenda: produto ? formatarMoedaBRL(produto.precoVenda) : "",
    precoCusto: produto?.precoCusto ? formatarMoedaBRL(produto.precoCusto) : "", condicao: produto?.condicao ?? "",
    ...Object.fromEntries(atributosProduto.map((key) => [key, produto?.[key] ?? ""])) as Record<typeof atributosProduto[number], string>,
  };
}

function formValues(form: ProdutoForm) {
  const precoVenda = moedaParaDecimal(form.precoVenda);
  const precoCusto = moedaParaDecimal(form.precoCusto);
  return {
    ...form, precoVenda: precoVenda.estado === "valido" ? precoVenda.decimal : "",
    precoCusto: precoCusto.estado === "valido" ? precoCusto.decimal : precoCusto.estado === "vazio" ? null : "",
    condicao: form.condicao || null,
    ...Object.fromEntries(atributosProduto.map((key) => [key, form[key].trim() || null])),
  };
}

export function produtoFormErrors(form: ProdutoForm, editando = false): Partial<Record<keyof ProdutoForm, string>> {
  const input = formValues(form);
  const errors: Partial<Record<keyof ProdutoForm, string>> = {};
  for (const key of Object.keys(form) as (keyof ProdutoForm)[]) {
    if (key === "controleEstoque") {
      if (!editando && form[key] !== "QUANTIDADE" && form[key] !== "UNIDADES") errors[key] = "Selecione o controle de estoque.";
      continue;
    }
    if (!normalizeProdutoInput({ [key]: input[key] }, true)) {
      errors[key] = key === "precoVenda" || key === "precoCusto"
        ? "Informe um valor em reais com até 9 dígitos inteiros e 2 decimais."
        : "Informe um valor válido para este campo.";
    }
  }
  return errors;
}

export function produtoFormInput(form: ProdutoForm, editando = false): ProdutoInput | null {
  const values = formValues(form);
  const { controleEstoque, ...editable } = values;
  return normalizeProdutoInput(editando ? editable : { ...editable, controleEstoque }, editando) as ProdutoInput | null;
}
