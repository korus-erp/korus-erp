import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ConferenciaConversao } from "./conferencia-conversao";
import { relayOrcamentos } from "../services/orcamentos-relay";

const empresaId = crypto.randomUUID(),
  filialId = crypto.randomUUID(),
  id = crypto.randomUUID();
const origem = "http://localhost:3000";
const caixaId = crypto.randomUUID(),
  produtoId = crypto.randomUUID(),
  unidade = crypto.randomUUID();
const sala = crypto.randomUUID(),
  deposito = crypto.randomUUID(),
  outro = crypto.randomUUID();
const item = {
  produtoId,
  nome: "Cadeira",
  quantidade: 6,
  precoUnitario: "200.00",
  precoAtual: "250.00",
  divergente: true,
  total: "1200.00",
  controle: "QUANTIDADE",
  disponivel: 6,
  locais: [
    { localId: sala, descricao: "Salão", disponivel: 2, unidades: [] },
    { localId: deposito, descricao: "Depósito", disponivel: 4, unidades: [] },
  ],
};
const dados = {
  numero: "ORC-000001",
  versaoAtual: 1,
  versaoComercial: 1,
  validadeAte: "2026-12-25T02:59:59.999Z",
  frete: "0.00",
  total: "1400.00",
  cliente: null,
  situacaoCliente: "SEM_ACESSO",
  caixas: [{ id: caixaId, abertaEm: "2026-12-24T12:00:00Z" }],
  itens: [
    item,
    {
      ...item,
      produtoId: outro,
      nome: "Mesa",
      quantidade: 1,
      total: "200.00",
      controle: "UNIDADES",
      disponivel: 1,
      locais: [
        {
          localId: sala,
          descricao: "Salão",
          disponivel: 1,
          unidades: [unidade],
        },
      ],
    },
  ],
  impedimentos: [],
  apta: false,
};
const props = { empresaId, filialId, id, versaoAtual: 1, versaoComercial: 1 };

function usarBff(backend: typeof fetch) {
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    const req = new Request(origem + url, init);
    req.headers.set("origin", origem);
    req.headers.set("cookie", "korus_session=" + "a".repeat(43));
    return relayOrcamentos(
      req,
      origem,
      { empresaId, filialId, recurso: url.split("/").slice(-2) },
      backend,
    );
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("confere pelo BFF com caixa, locais e UUID selecionados explicitamente", async () => {
  const user = userEvent.setup();
  const backend = vi
    .fn()
    .mockResolvedValueOnce(Response.json(dados))
    .mockResolvedValueOnce(Response.json({ ...dados, apta: true }));
  usarBff(backend);
  render(<ConferenciaConversao {...props} />);
  expect(await screen.findByText(/sem acesso a clientes/i)).toBeTruthy();
  expect(screen.getAllByText(/preço diferente/i)).toHaveLength(2);
  const caixa = screen.getByRole("combobox");
  expect((caixa as HTMLSelectElement).value).toBe("");
  await user.selectOptions(caixa, caixaId);
  await user.type(screen.getByLabelText("Cadeira · Salão"), "2");
  await user.type(screen.getByLabelText("Cadeira · Depósito"), "4");
  const opcao = screen.getByRole("checkbox");
  expect((opcao as HTMLInputElement).checked).toBe(false);
  await user.click(opcao);
  await user.click(
    screen.getByRole("button", { name: "Conferir distribuição" }),
  );
  expect(await screen.findByText(/distribuição conferida/i)).toBeTruthy();
  expect(JSON.parse(backend.mock.calls[1][1].body)).toEqual({
    versaoEsperada: 1,
    comercialEsperada: 1,
    caixaId,
    distribuicao: [
      { produtoId, localId: sala, quantidade: 2 },
      { produtoId, localId: deposito, quantidade: 4 },
      { produtoId: outro, localId: sala, quantidade: 1, unidades: [unidade] },
    ],
  });
  const confirmar = screen.getByRole("button", {name: "Confirmar conversão"});
  expect(confirmar.hasAttribute("disabled")).toBe(true);
  await user.click(screen.getByLabelText(/prosseguir sem identificação/i));
  backend.mockRejectedValueOnce(new Error("Resposta perdida")).mockResolvedValueOnce(
    Response.json({vendaId: id, estado:"EM_ANDAMENTO"}, {status:201}),
  );
  await user.click(confirmar);
  await user.click(await screen.findByRole("button", {name:"Recuperar venda"}));
  expect(backend.mock.calls[2][1].body).toBe(backend.mock.calls[3][1].body);
  expect(JSON.parse(backend.mock.calls[2][1].body)).toEqual({
    ...JSON.parse(backend.mock.calls[1][1].body), confirmado:true, prosseguirSemCliente:true,
    chaveIdempotencia:expect.any(String),
  });
  expect((await screen.findByRole("link",{name:"Abrir carrinho no PDV"})).getAttribute("href")).toBe(
    "/app/vendas/nova?filialId=" + filialId + "&carrinho=" + id,
  );
});

test.each([200, 503, 401, 403, 404])("reconsulta o saldo após conflito sem repetir a reserva (HTTP %i)", async (status) => {
  const user = userEvent.setup();
  const proposta = { ...dados, situacaoCliente:"SEM_VINCULO", itens:[item] };
  const backend = vi.fn()
    .mockResolvedValueOnce(Response.json(proposta))
    .mockResolvedValueOnce(Response.json({...proposta, apta:true}))
    .mockResolvedValueOnce(Response.json({code:"CONFLICT",statusCode:409,message:"Conflito",requestId:"r1"},{status:409}))
    .mockResolvedValueOnce(status === 200 ?
      Response.json({...proposta,impedimentos:["SALDO"],itens:[{...item,disponivel:5}]}) :
      Response.json({ statusCode:status, code:"INTERNAL", message:"Falha", requestId:"r2" }, {status}))
    .mockResolvedValueOnce(Response.json({...proposta, apta:true}));
  usarBff(backend);
  render(<ConferenciaConversao {...props}/>);
  await user.selectOptions(await screen.findByRole("combobox"), caixaId);
  await user.type(screen.getByLabelText("Cadeira · Salão"), "2");
  await user.type(screen.getByLabelText("Cadeira · Depósito"), "4");
  await user.click(screen.getByText("Conferir distribuição"));
  await user.click(await screen.findByText("Confirmar conversão"));
  await screen.findByRole("alert");
  if (status === 200) expect(screen.getByText(/Solicitado: 6.*Disponível: 5/)).toBeTruthy();
  if ([401,403,404].includes(status)) {
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByText(/ORC-000001/)).toBeNull();
  } else {
    expect(screen.getByLabelText("Cadeira · Salão")).toHaveProperty("value", "2");
    expect(screen.getByRole("combobox")).toHaveProperty("value", caixaId);
  }
  expect(screen.queryByText("Confirmar conversão")).toBeNull();
  expect(backend.mock.calls.map(([url]) => String(url).split("/").at(-1))).toEqual(["conferir","conferir","converter","conferir"]);
  if (status === 503) {
    await user.click(screen.getByText("Conferir distribuição"));
    expect(await screen.findByText("Confirmar conversão")).toBeTruthy();
  }
});

test("orienta revisão com frete, saldo insuficiente e caixa fechado", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json({
        ...dados,
        frete: "10.00",
        caixas: [],
        itens: [{ ...item, disponivel: 4 }],
        impedimentos: ["FRETE", "SALDO", "CAIXA", "EXPIRADO"],
      }),
    ),
  );
  render(<ConferenciaConversao {...props} />);
  expect(await screen.findByText(/revise.*frete/i)).toBeTruthy();
  expect(screen.getByText(/solicitado: 6.*disponível: 4/i)).toBeTruthy();
  expect(screen.getByText(/caixa aberto/i)).toBeTruthy();
  expect(screen.getByText(/expirada/i)).toBeTruthy();
});

test.each([
  ["AUTHORIZATION", "Você não tem acesso a esta operação."],
  [
    "MODULE_DISABLED",
    "Um módulo necessário para conferir a proposta está indisponível.",
  ],
])(
  "protege o conteúdo após negação por perfil ou módulo (%s)",
  async (code, mensagem) => {
    const user = userEvent.setup();
    const backend = vi
      .fn()
      .mockResolvedValueOnce(Response.json(dados))
      .mockResolvedValueOnce(
        Response.json(
          { code, statusCode: 403, message: "Indisponível", requestId: "r1" },
          { status: 403 },
        ),
      );
    usarBff(backend);
    render(<ConferenciaConversao {...props} />);
    await user.selectOptions(await screen.findByRole("combobox"), caixaId);
    await user.click(
      screen.getByRole("button", { name: "Conferir distribuição" }),
    );
    expect(await screen.findByText(mensagem)).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByText(/ORC-000001/)).toBeNull();
  },
);

test("impede o reenvio enquanto aguarda e preserva a seleção em erro recuperável", async () => {
  const user = userEvent.setup();
  let resolver!: (resposta: Response) => void;
  const espera = new Promise<Response>((resolve) => {
    resolver = resolve;
  });
  const backend = vi
    .fn()
    .mockResolvedValueOnce(Response.json(dados))
    .mockReturnValueOnce(espera);
  usarBff(backend);
  render(<ConferenciaConversao {...props} />);
  await user.selectOptions(await screen.findByRole("combobox"), caixaId);
  const opcao = screen.getByRole("checkbox") as HTMLInputElement;
  await user.click(opcao);
  await user.dblClick(
    screen.getByRole("button", { name: "Conferir distribuição" }),
  );
  expect(backend).toHaveBeenCalledTimes(2);
  resolver(
    Response.json(
      {
        code: "INTERNAL",
        statusCode: 503,
        message: "Indisponível",
        requestId: "r2",
      },
      { status: 503 },
    ),
  );
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(opcao.checked).toBe(true);
});

test("bloqueia o mesmo UUID em dois locais antes de reenviar", async () => {
  const user = userEvent.setup();
  const mesa = dados.itens[1];
  const backend = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        ...dados,
        itens: [
          {
            ...mesa,
            quantidade: 2,
            locais: [
              mesa.locais[0],
              { ...mesa.locais[0], localId: deposito, descricao: "Depósito" },
            ],
          },
        ],
      }),
    );
  usarBff(backend);
  render(<ConferenciaConversao {...props} />);
  await user.selectOptions(await screen.findByRole("combobox"), caixaId);
  for (const opcao of screen.getAllByRole("checkbox")) await user.click(opcao);
  await user.click(
    screen.getByRole("button", { name: "Conferir distribuição" }),
  );
  expect(await screen.findByText(/mesma unidade/i)).toBeTruthy();
  expect(backend).toHaveBeenCalledTimes(1);
});
