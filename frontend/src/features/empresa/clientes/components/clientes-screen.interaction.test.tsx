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
const clienteDetalhe = {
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
};

function listar() {
  return Response.json({ itens: [cliente], total: 1, pagina: 1, limite: 20 });
}

function abrirClientes() {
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
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("operacional vê o documento completo e consulta o endereço do cliente", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.endsWith(cliente.id) ? Response.json(clienteDetalhe) : listar(),
    ),
  );
  abrirClientes();

  expect(await screen.findByText("529.982.247-25")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Ver Maria da Silva" }));
  expect(await screen.findByText("Avenida Paulista")).toBeTruthy();
});

test("impede CPF na busca por nome e usa somente o corpo da busca por documento", async () => {
  const documento = "529.982.247-25";
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "POST" ? Response.json({ cliente: clienteDetalhe }) : listar(),
  );
  vi.stubGlobal("fetch", fetchMock);
  abrirClientes();
  await screen.findByRole("button", { name: "Ver Maria da Silva" });
  const urlInicial = window.location.href;
  const usuario = userEvent.setup();

  await usuario.type(screen.getByRole("textbox", { name: "Nome ou razão social" }), documento);
  await usuario.click(screen.getByRole("button", { name: "Buscar" }));

  const aviso = screen.getByRole("alert");
  expect(aviso.textContent).toContain("Use o nome ou a razão social");
  expect(
    screen.getByRole("textbox", { name: "Nome ou razão social" }).getAttribute("aria-describedby"),
  ).toBe(aviso.id);
  expect(window.location.href).toBe(urlInicial);
  expect(fetchMock).toHaveBeenCalledTimes(1);

  await usuario.type(screen.getByRole("textbox", { name: "CPF ou CNPJ" }), documento);
  await usuario.click(screen.getByRole("button", { name: "Localizar" }));
  await screen.findByText("Avenida Paulista");

  const [urlBusca, opcoes] = fetchMock.mock.calls[1];
  expect(urlBusca).toMatch(/\/clientes\/busca$/);
  expect(window.location.href).toBe(urlInicial);
  expect(opcoes?.method).toBe("POST");
  expect(JSON.parse(String(opcoes?.body))).toEqual({ documento });
});

test("ao revisar uma edição concorrente, reenvia o número digitado com o bairro da nova versão", async () => {
  const usuario = userEvent.setup();
  const versaoAtual = {
    ...clienteDetalhe,
    versao: 2,
    endereco: { ...clienteDetalhe.endereco, bairro: "Bela Vista" },
  };
  const alteracoes: unknown[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (!url.endsWith(cliente.id)) return listar();
    if (init?.method !== "PATCH") {
      return Response.json(alteracoes.length ? versaoAtual : clienteDetalhe);
    }

    alteracoes.push(JSON.parse(String(init.body)));
    return alteracoes.length === 1
      ? Response.json({ code: "CONFLICT" }, { status: 409 })
      : Response.json({
          ...versaoAtual,
          versao: 3,
          endereco: { ...versaoAtual.endereco, numero: "20" },
        });
  });
  vi.stubGlobal("fetch", fetchMock);
  abrirClientes();

  await usuario.click(await screen.findByRole("button", { name: "Ver Maria da Silva" }));
  await usuario.click(await screen.findByRole("button", { name: "Editar" }));
  const numero = screen.getByRole("textbox", { name: "Número" });
  await usuario.clear(numero);
  await usuario.type(numero, "20");
  await usuario.click(screen.getByRole("button", { name: "Salvar cliente" }));

  await usuario.click(await screen.findByRole("button", { name: "Revisar cadastro atual" }));
  await usuario.click(await screen.findByRole("button", { name: "Usar versão atual" }));
  expect((numero as HTMLInputElement).value).toBe("20");
  await usuario.click(screen.getByRole("button", { name: "Salvar cliente" }));
  await screen.findByText("Cliente atualizado");

  expect(alteracoes).toEqual([
    { versaoEsperada: 1, endereco: { ...clienteDetalhe.endereco, numero: "20" } },
    { versaoEsperada: 2, endereco: { ...versaoAtual.endereco, numero: "20" } },
  ]);
});
