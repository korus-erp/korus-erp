import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { ClientesScreen } from "./clientes-screen";

const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";
const cliente = {
  id: "33333333-3333-4333-8333-333333333333",
  cpf: "52998224725",
  cnpj: null,
  nome: "Maria da Silva",
  bairro: "Centro",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("operacional vê o documento completo e consulta o endereço do cliente", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.endsWith(cliente.id)
        ? Response.json({
            ...cliente,
            versao: 1,
            telefone: null,
            endereco: {
              cep: "01310100",
              logradouro: "Avenida Paulista",
              numero: "12A",
              complemento: null,
              bairro: "Centro",
              cidade: "São Paulo",
              uf: "SP",
            },
          })
        : Response.json({ itens: [cliente], total: 1, pagina: 1, limite: 20 }),
    ),
  );
  render(
    <ToastProvider>
      <ClientesScreen
        empresaId={empresaId}
        filialId={filialId}
        vendasHabilitadas
        initialQuery={{ busca: "", pagina: 1 }}
      />
    </ToastProvider>,
  );
  expect(await screen.findByText("529.982.247-25")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Ver Maria da Silva" }));
  expect(await screen.findByText("Avenida Paulista")).toBeTruthy();
});
