import { expect, test } from "vitest";
import { alteracoesCliente, consultaInicial, pareceDadoCadastral } from "./cliente";

test("um campo de endereço editado preserva os outros campos da versão revisada", () => {
  const original = {
    nome: null,
    telefone: null,
    endereco: {
      cep: "01310100",
      logradouro: "Avenida Paulista",
      numero: "12A",
      complemento: null,
      bairro: "Bela Vista",
      cidade: "São Paulo",
      uf: "SP",
    },
  };
  const revisado = { ...original, endereco: { ...original.endereco, bairro: "Centro" } };
  const rascunho = { ...original, endereco: { ...original.endereco, numero: "14" } };
  expect(alteracoesCliente(rascunho, original, revisado)).toEqual({
    endereco: { ...revisado.endereco, numero: "14" },
  });
});

test("a busca por nome não persiste documento ou telefone nos filtros", () => {
  expect(pareceDadoCadastral("529.982.247-25")).toBe(true);
  expect(pareceDadoCadastral("00.000.000/E08G-12")).toBe(true);
  expect(pareceDadoCadastral("(11) 91234-5678")).toBe(true);
  expect(consultaInicial(new URLSearchParams({ busca: "52998224725" })).busca).toBe("");
  expect(consultaInicial(new URLSearchParams({ busca: "Loja 24 Horas" })).busca).toBe(
    "Loja 24 Horas",
  );
});
