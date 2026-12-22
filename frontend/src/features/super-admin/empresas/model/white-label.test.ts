import { expect, it } from "vitest";
import { nomeExibicaoValido } from "./white-label";

it("aceita texto simples de até 80 caracteres após aparar espaços", () => {
  expect(nomeExibicaoValido(` ${"É".repeat(80)} `)).toBe(true);
  expect(nomeExibicaoValido("É".repeat(81))).toBe(false);
  expect(nomeExibicaoValido("  ")).toBe(false);
  expect(nomeExibicaoValido("Korus\nLoja")).toBe(false);
});
