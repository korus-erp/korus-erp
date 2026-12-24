import { expect, test } from "vitest";
import { distribuir } from "./conferencia";

test("preserva a linha de origem sem selecionar unidades ou locais em branco", () => {
  const itens = [
    {
      produtoId: "p",
      controle: "QUANTIDADE" as const,
      locais: [{ localId: "l1" }, { localId: "l2" }],
    },
    {
      produtoId: "u",
      controle: "UNIDADES" as const,
      locais: [{ localId: "l1" }],
    },
  ];
  const campos = new FormData();
  campos.set("pl1", "2");
  expect(distribuir(itens, campos)).toEqual([
    { produtoId: "p", localId: "l1", quantidade: 2 },
  ]);
  campos.append("ul1", "A");
  campos.append("ul1", "A");
  expect(() => distribuir(itens, campos)).toThrow(/unidade/i);
});
