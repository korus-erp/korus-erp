import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ProductBulkImport } from "./product-bulk-import";
import { importarCsv } from "../services/importacao-service";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("../services/importacao-service", () => ({
  importarCsv: vi.fn(),
  baixarCsv: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const props = {
  empresaId: "11111111-1111-4111-8111-111111111111",
  filialId: "22222222-2222-4222-8222-222222222222",
  onClose: vi.fn(),
  onImported: vi.fn(),
};
function file(csv: string) {
  const f = new File([csv], "produtos.csv", { type: "text/csv" });
  f.arrayBuffer = async () => new TextEncoder().encode(csv).buffer;
  return f;
}
test("tabs têm teclado e modelo livre exibe equivalência sem permitir coluna repetida", async () => {
  vi.mocked(importarCsv).mockResolvedValue({
    estado: "MAPEAR",
    cabecalhos: ["Descrição", "Valor"],
    erros: [],
  });
  const user = userEvent.setup();
  render(<ProductBulkImport {...props} />);
  expect(
    screen.getByRole("button", { name: "Baixar modelo CSV" }),
  ).toBeTruthy();
  screen.getByRole("tab", { name: "Modelo definido" }).focus();
  await user.keyboard("{ArrowRight}");
  expect(
    screen
      .getByRole("tab", { name: "Modelo livre" })
      .getAttribute("aria-selected"),
  ).toBe("true");
  await user.upload(
    screen.getByLabelText("Arquivo CSV"),
    file("Descrição;Valor\nCapa;10"),
  );
  const nome = await screen.findByLabelText("Nome");
  await user.selectOptions(nome, "Descrição");
  const venda = screen.getByLabelText("Preço de venda");
  expect(
    (
      within(venda).getByRole("option", {
        name: "Descrição",
      }) as HTMLOptionElement
    ).disabled,
  ).toBe(true);
  expect(
    screen.queryByRole("button", { name: "Confirmar importação" }),
  ).toBeNull();
});
test("requer prévia, confirma com revisão e mantém erro por linha sem sucesso falso", async () => {
  const mock = vi.mocked(importarCsv);
  mock
    .mockResolvedValueOnce({
      estado: "PREVIA",
      revisao: "a".repeat(64),
      cabecalhos: ["nome"],
      erros: [],
      linhas: [
        {
          linha: 2,
          acao: "CRIAR",
          nome: "<script>alert(1)</script>",
          categoria: "Capas",
          valores: { precoVenda: "10.00" },
        },
      ],
      novasCategorias: ["Capas"],
    })
    .mockResolvedValueOnce({
      estado: "REJEITADA",
      cabecalhos: ["nome"],
      erros: [{ linha: 2, motivo: "Produto não disponível nesta filial." }],
    });
  const user = userEvent.setup();
  render(<ProductBulkImport {...props} />);
  await user.upload(screen.getByLabelText("Arquivo CSV"), file("nome\nCapa"));
  await user.click(screen.getByRole("button", { name: "Gerar prévia" }));
  expect(await screen.findByText("<script>alert(1)</script>")).toBeTruthy();
  expect(document.querySelector("script")).toBeNull();
  await user.click(
    screen.getByRole("button", { name: "Confirmar importação" }),
  );
  expect(
    await screen.findByText(/Linha 2: Produto não disponível/),
  ).toBeTruthy();
  expect(mock.mock.calls[1][2].revisao).toBe("a".repeat(64));
  expect(props.onImported).not.toHaveBeenCalled();
});
