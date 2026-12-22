import type { TemaPublicado } from "@/config/white-label";
import { formatarMoedaBRL } from "@/lib/moeda";

export type TipoDecisao = "AUTORIZADA" | "RECUSADA";
export type PropostaPublica = {
  propostaId: string;
  numeroVersao: number;
  tipo: "ORCAMENTO" | "PRECO_ACORDADO";
  diagnostico: string;
  itens: { descricao: string; quantidade: number; valorUnitario: string }[];
  valorTotal: string;
  taxaDiagnostico?: string;
  condicoes: string | null;
  condicoesGarantia: string | null;
  terceirizacoes: { id: string; escopo: string; prestadorAcordado: string | null }[];
  expiraEm: string;
  temaPublicado?: TemaPublicado | null;
};
export type ResultadoDecisao = { decisaoId: string; numeroVersao: number; situacao: "AUTORIZADA" | "RECUSADA_AGUARDANDO_RETIRADA"; repetido: boolean };
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string";
const nullable = (value: unknown): value is string | null => value === null || text(value);
const money = (value: unknown): value is string => text(value) && /^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(value);
const version = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= 2_147_483_647;
const uuid = (value: unknown): value is string => text(value) && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export function tokenFromFragment(fragment: string): string | undefined {
  const params = new URLSearchParams(fragment.replace(/^#/, ""));
  const tokens = params.getAll("token");
  return tokens.length === 1 && /^[A-Za-z0-9_-]{43}$/.test(tokens[0]) ? tokens[0] : undefined;
}
export function isPropostaPublica(value: unknown): value is PropostaPublica {
  if (!object(value)) return false;
  return uuid(value.propostaId) && version(value.numeroVersao) && (value.tipo === "ORCAMENTO" || value.tipo === "PRECO_ACORDADO")
    && text(value.diagnostico) && Array.isArray(value.itens) && value.itens.every((item: unknown) => object(item) && text(item.descricao) && version(item.quantidade) && money(item.valorUnitario))
    && money(value.valorTotal) && (value.taxaDiagnostico === undefined || money(value.taxaDiagnostico)) && nullable(value.condicoes) && nullable(value.condicoesGarantia)
    && Array.isArray(value.terceirizacoes) && value.terceirizacoes.every((item: unknown) => object(item) && uuid(item.id) && text(item.escopo) && nullable(item.prestadorAcordado))
    && text(value.expiraEm) && !Number.isNaN(Date.parse(value.expiraEm));
}
export function isResultadoDecisao(value: unknown): value is ResultadoDecisao {
  return object(value) && uuid(value.decisaoId) && version(value.numeroVersao)
    && (value.situacao === "AUTORIZADA" || value.situacao === "RECUSADA_AGUARDANDO_RETIRADA") && typeof value.repetido === "boolean";
}
export { formatarMoedaBRL };
