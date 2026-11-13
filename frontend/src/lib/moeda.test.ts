import { expect, test } from "vitest";
import { formatarMoedaBRL, mascararEntradaMoedaBRL, moedaParaDecimal } from "./moeda";

test("converte BRL visual em decimal canônico sem aritmética binária", () => {
  for (const [visual, api] of [
    ["R$ 0,00", "0.00"], ["R$ 0,01", "0.01"], ["R$ 10,00", "10.00"],
    ["R$ 299,90", "299.90"], ["R$ 1.250,50", "1250.50"],
    ["R$ 10.000,00", "10000.00"], ["R$ 999.999.999,99", "999999999.99"],
  ]) {
    expect(moedaParaDecimal(visual)).toEqual({ estado: "valido", decimal: api });
    expect(formatarMoedaBRL(api)).toBe(visual);
  }
});
test("distingue vazio, inválido, zero e limites do contrato", () => {
  expect(moedaParaDecimal(" ")).toEqual({ estado: "vazio" });
  expect(moedaParaDecimal("0")).toEqual({ estado: "valido", decimal: "0.00" });
  for (const invalid of ["-1", "abc", "R$ 1.25,50", "1,234", "1000000000,00", "1e3", "NaN"]) expect(moedaParaDecimal(invalid).estado).toBe("invalido");
  expect(() => formatarMoedaBRL("12.345")).toThrow();
});
test("máscara progressiva aceita colagem de milhares e centavos", () => {
  expect(mascararEntradaMoedaBRL("1")).toBe("R$ 0,01");
  expect(mascararEntradaMoedaBRL("R$ 1.250,50")).toBe("R$ 1.250,50");
  expect(mascararEntradaMoedaBRL("125050")).toBe("R$ 1.250,50");
  expect(mascararEntradaMoedaBRL("99999999999")).toBe("R$ 999.999.999,99");
  expect(mascararEntradaMoedaBRL("")).toBe("");
});
