import { expect, test } from "vitest";
import { extratoCaixa, formatarTotalCaixa, type CaixaDetalhe, type MovimentoCaixa } from "./caixa";

const abertura = "2026-12-08T12:00:00.000Z";
const caixa: CaixaDetalhe = {
  id: "caixa",
  estado: "ABERTO",
  abertaEm: abertura,
  abertaPorNome: "Mariana Costa",
  fechadoEm: null,
  fechadoPorNome: null,
  fundoInicial: "0.00",
  saldoDinheiro: "0.00",
  fechamento: null,
  movimentos: [],
};

const movimento = (
  id: string,
  tipo: MovimentoCaixa["tipo"],
  valor: string,
  ocorridoEm: string,
  meio: MovimentoCaixa["meio"] = "DINHEIRO",
): MovimentoCaixa => ({
  id, tipo, valor, ocorridoEm, meio,
  motivo: null, atorUsuarioId: "operador", atorNome: "Mariana Costa",
});

test("ordena o extrato e separa fundo inicial, reforços, sangrias e receita de OS", () => {
  const recebimentos = "2026-12-08T14:00:00.000Z";
  const { movimentos, totais } = extratoCaixa({
    ...caixa,
    fundoInicial: "200.00",
    movimentos: [
      movimento("1", "FUNDO", "200.00", abertura),
      movimento("2", "FUNDO", "25.05", "2026-12-08T13:00:00.000Z"),
      movimento("3", "PAGAMENTO_OS", "0.10", recebimentos, "PIX"),
      movimento("4", "PAGAMENTO_OS", "0.20", recebimentos, "CARTAO_DEBITO"),
      movimento("5", "SANGRIA", "10.03", "2026-12-08T15:00:00.000Z"),
    ],
  });

  expect(movimentos.map(({ id, titulo, valorExibido }) => [id, titulo, valorExibido])).toEqual([
    ["5", "Sangria", "− R$ 10,03"],
    ["4", "Recebimento de OS", "R$ 0,20"],
    ["3", "Recebimento de OS", "R$ 0,10"],
    ["2", "Reforço de fundo", "R$ 25,05"],
    ["1", "Fundo inicial", "R$ 200,00"],
  ]);
  expect(totais).toEqual({ reforcos: BigInt(2505), sangrias: BigInt(1003), recebimentosOs: BigInt(30), vendasLiquidas: BigInt(0) });
});

test("conta o primeiro fundo como reforço quando o caixa foi aberto sem fundo", () => {
  const { movimentos, totais } = extratoCaixa({
    ...caixa,
    movimentos: [movimento("1", "FUNDO", "15.01", "2026-12-08T13:00:00.000Z")],
  });

  expect(movimentos[0].titulo).toBe("Reforço de fundo");
  expect(totais).toEqual({ reforcos: BigInt(1501), sangrias: BigInt(0), recebimentosOs: BigInt(0), vendasLiquidas: BigInt(0) });
});

test("aplica o sinal do estorno sem alterar fundos ou OS", () => {
  const { totais, movimentos } = extratoCaixa({ ...caixa, movimentos: [
    movimento("1", "PAGAMENTO_VENDA", "10.00", abertura),
    movimento("2", "ESTORNO_VENDA", "10.05", abertura, "PIX"),
  ] });
  expect(formatarTotalCaixa(totais.vendasLiquidas)).toBe("− R$ 0,05");
  expect(totais.reforcos).toBe(BigInt(0));
  expect(movimentos[0].titulo).toBe("Estorno de venda");
});

test("formata totais em reais sem perder centavos em somas grandes", () => {
  expect(formatarTotalCaixa(BigInt(0))).toBe("R$ 0,00");
  expect(formatarTotalCaixa(BigInt("9007199254740993"))).toBe("R$ 90.071.992.547.409,93");
});
