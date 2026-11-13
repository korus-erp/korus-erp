import { expect, test } from "vitest";
import { comandoDoFormulario, type MovimentoFormInput } from "./estoque";
const input: MovimentoFormInput = { produtoId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", tipo: "ENTRADA", sentido: "AUMENTO", classificacao: "PROPRIO_LOJA", quantidade: "1", localId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", origem: "Fornecedor", destino: "", custo: "R$ 1.250,50", justificativa: "", observacao: "" };
test("custo visual brasileiro chega ao contrato decimal exato", () => {
  expect(comandoDoFormulario(input).custoUnitario).toBe("1250.50");
  expect(comandoDoFormulario({ ...input, custo: "" }).custoUnitario).toBeUndefined();
  expect(() => comandoDoFormulario({ ...input, custo: "-1" })).toThrow("Custo unitário inválido");
});
