import type { MeioPagamento } from "@/features/empresa/caixas/model/caixa";

export type Recebimento = { meio: MeioPagamento; valor: string; parcelas?: number };
export const centavos = (valor: string) => {
  const [inteiro, fracao = ""] = valor.replace(",", ".").split(".");
  return BigInt(inteiro || "0") * BigInt(100) + BigInt(fracao.padEnd(2, "0"));
};
export const decimal = (valor: bigint) => `${valor / BigInt(100)}.${String(valor % BigInt(100)).padStart(2, "0")}`;
export function comporRecebimentos(total: string, pagamentos: Recebimento[]) {
  const t = centavos(total);
  const eletronico = pagamentos.filter(p => p.meio !== "DINHEIRO").reduce((s, p) => s + centavos(p.valor), BigInt(0));
  const dinheiro = pagamentos.filter(p => p.meio === "DINHEIRO").reduce((s, p) => s + centavos(p.valor), BigInt(0));
  const informado = eletronico + dinheiro;
  return { eletronico, dinheiro, informado, restante: informado < t ? t - informado : BigInt(0),
    troco: eletronico <= t && informado > t ? informado - t : BigInt(0),
    erro: eletronico > t ? "O pagamento eletrônico excede o total." : t === BigInt(0) && pagamentos.length ? "Venda com total zero exige composição sem pagamentos." : "" };
}
export function pagamentosHttp(pagamentos: Recebimento[]) {
  return pagamentos.map(p => p.meio === "DINHEIRO" ? { meio: p.meio, valorRecebido: p.valor }
    : { meio: p.meio, valor: p.valor, confirmadoManualmente: true, ...(p.parcelas ? { parcelas: p.parcelas } : {}) });
}
