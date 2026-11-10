import { expect, test, vi } from "vitest";
import { relayOperacionais } from "./operacionais-relay";
import { solicitarConviteOperacional } from "./operacionais-http";

const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";
const alvo = { empresaId, filialId };
const cadastro = { nome: "Ana", email: "ana@example.com" };
const usuario = {
  ...cadastro,
  id: "33333333-3333-4333-8333-333333333333",
  empresaId,
  filialId,
  estado: "PENDENTE_ATIVACAO",
  habilitada: false,
};
const cookie = `korus_session=${"a".repeat(43)}`;

test.each([false, true])(
  "histórico valida escopo e remove campos não públicos (outro alvo: %s)",
  async (outroAlvo) => {
    const backend = vi.fn<typeof fetch>(async () =>
      Response.json({
        empresaId,
        filialId,
        usuarioId: outroAlvo ? empresaId : usuario.id,
        pagina: 1,
        limite: 20,
        total: 1,
        token: "nao-publico",
        itens: [
          {
            id: "55555555-5555-4555-8555-555555555555",
            acao: "BLOQUEAR_CONTA",
            motivo: "Revisão",
            responsavel: "Admin",
            ocorridoEm: "2026-11-08T12:00:00Z",
            senha: "nao-publico",
          },
        ],
      }),
    );
    const request = new Request(
      "http://localhost:3000/api/usuarios?pagina=1&limite=20",
      { headers: { cookie } },
    );
    const response = await relayOperacionais(
      request,
      "http://localhost:3333",
      { ...alvo, usuarioId: usuario.id, acao: "historico-bloqueios" },
      backend,
    );
    expect(response.status).toBe(outroAlvo ? 503 : 200);
    expect(await response.text()).not.toMatch(/token|senha|nao-publico/);
  },
);
test("histórico não aceita mutação nem filtros fora do contrato", async () => {
  const backend = vi.fn<typeof fetch>();
  for (const request of [
    new Request("http://localhost:3000/api/usuarios", { method: "POST" }),
    new Request("http://localhost:3000/api/usuarios?busca=nome", {
      headers: { cookie },
    }),
  ]) {
    const response = await relayOperacionais(
      request,
      "http://localhost:3333",
      { ...alvo, usuarioId: usuario.id, acao: "historico-bloqueios" },
      backend,
    );
    expect([400, 405]).toContain(response.status);
  }
  expect(backend).not.toHaveBeenCalled();
});

test.each(["bloquear", "desbloquear"] as const)(
  "BFF encaminha %s com justificativa e valida escopo",
  async (acao) => {
    const estado = acao === "bloquear" ? "BLOQUEADA" : "ATIVA";
    const backend = vi.fn<typeof fetch>(async () =>
      Response.json({ ...usuario, estado, habilitada: true }),
    );
    const request = new Request("http://localhost:3000/api/usuarios", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        cookie,
        "content-type": "application/json",
      },
      body: JSON.stringify({ justificativa: "Acesso revisado" }),
    });
    const response = await relayOperacionais(
      request,
      "http://localhost:3333",
      { ...alvo, usuarioId: usuario.id, acao },
      backend,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: usuario.id, estado });
    expect(backend.mock.calls[0][1]?.body).toBe(
      JSON.stringify({ justificativa: "Acesso revisado" }),
    );
  },
);
test("cliente de convite atravessa o BFF com corpo HTTP vazio sem rejeição de validação", async () => {
  const backend = vi.fn<typeof fetch>(async () =>
    Response.json({ estado: "SOLICITADO" }, { status: 202 }),
  );
  const transport: typeof fetch = async (input, init) => {
    expect(init?.body).toBeUndefined();
    const serverInit: RequestInit & { duplex: "half" } = {
      ...init,
      headers: {
        origin: "http://localhost:3000",
        cookie,
        "Content-Length": "0",
      },
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.close();
        },
      }),
      duplex: "half",
    };
    return relayOperacionais(
      new Request(new URL(String(input), "http://localhost:3000"), serverInit),
      "http://localhost:3333",
      { ...alvo, usuarioId: usuario.id, acao: "convite" },
      backend,
    );
  };
  await expect(
    solicitarConviteOperacional(empresaId, filialId, usuario.id, transport),
  ).resolves.toBeUndefined();
  expect(backend).toHaveBeenCalledOnce();
  expect(String(backend.mock.calls[0][0])).toContain(
    `/usuarios/${usuario.id}/convite`,
  );
});
test.each([false, true])(
  "convite aceita POST sem payload (stream vazio: %s)",
  async (stream) => {
    const backend = vi.fn<typeof fetch>(async () =>
      Response.json({ estado: "SOLICITADO" }, { status: 202 }),
    );
    const init: RequestInit & { duplex: "half" } = {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        cookie,
        "Content-Length": "0",
      },
      ...(stream
        ? {
            body: new ReadableStream<Uint8Array>({
              start(controller) {
                controller.close();
              },
            }),
          }
        : {}),
      duplex: "half",
    };
    const response = await relayOperacionais(
      new Request("http://localhost:3000/api/usuarios/convite", init),
      "http://localhost:3333",
      { ...alvo, usuarioId: usuario.id, acao: "convite" },
      backend,
    );
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ estado: "SOLICITADO" });
    expect(backend).toHaveBeenCalledOnce();
    expect(backend.mock.calls[0][1]?.body).toBeUndefined();
  },
);
function post(body: unknown = cadastro, origin = "http://localhost:3000") {
  return new Request("http://localhost:3000/api/usuarios", {
    method: "POST",
    headers: { origin, cookie, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
test.each(["{}", "\n", '{"email":"outro@example.test"}'])(
  "convite continua rejeitando payload inesperado %j",
  async (body) => {
    const backend = vi.fn<typeof fetch>();
    const request = new Request("http://localhost:3000/api/usuarios/convite", {
      method: "POST",
      headers: { origin: "http://localhost:3000", cookie },
      body,
    });
    const response = await relayOperacionais(
      request,
      "http://localhost:3333",
      { ...alvo, usuarioId: usuario.id, acao: "convite" },
      backend,
    );
    expect(response.status).toBe(400);
    expect(backend).not.toHaveBeenCalled();
  },
);
test("convite limita a leitura e cancela stream que não termina", async () => {
  const cancel = vi.fn();
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers: { origin: "http://localhost:3000", cookie },
    body: new ReadableStream<Uint8Array>({ cancel }),
    duplex: "half",
  };
  const backend = vi.fn<typeof fetch>();
  const response = await relayOperacionais(
    new Request("http://localhost:3000/api/usuarios/convite", init),
    "http://localhost:3333",
    { ...alvo, usuarioId: usuario.id, acao: "convite" },
    backend,
    10,
  );
  expect(response.status).toBe(400);
  expect(cancel).toHaveBeenCalledOnce();
  expect(backend).not.toHaveBeenCalled();
});
test("encaminha cadastro e cookie ao backend sem propagar dados sensíveis na resposta", async () => {
  const backend = vi.fn<typeof fetch>(async () =>
    Response.json({ ...usuario, token: "segredo" }, { status: 201 }),
  );
  const response = await relayOperacionais(
    post(),
    "http://127.0.0.1:3333",
    alvo,
    backend,
  );
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual(usuario);
  expect(backend.mock.calls[0][1]).toMatchObject({
    method: "POST",
    headers: { Cookie: cookie, Origin: "http://localhost:3000" },
  });
});
test.each([
  { nome: "Ana", email: "ana@example.com", perfil: "ADMINISTRADOR" },
  { nome: "Ana", email: "invalido" },
])("recusa overposting e entrada inválida sem chamar a API", async (body) => {
  const backend = vi.fn<typeof fetch>();
  expect(
    (
      await relayOperacionais(
        post(body),
        "http://localhost:3333",
        alvo,
        backend,
      )
    ).status,
  ).toBe(400);
  expect(backend).not.toHaveBeenCalled();
});
test("recusa origem externa e sessão ausente", async () => {
  const backend = vi.fn<typeof fetch>();
  expect(
    (
      await relayOperacionais(
        post(cadastro, "https://outro.test"),
        "http://localhost:3333",
        alvo,
        backend,
      )
    ).status,
  ).toBe(403);
  const req = post();
  req.headers.delete("cookie");
  expect(
    (await relayOperacionais(req, "http://localhost:3333", alvo, backend))
      .status,
  ).toBe(401);
  expect(backend).not.toHaveBeenCalled();
});
test("filtra consultas, protege escopo das respostas e preserva falhas públicas", async () => {
  const request = () =>
    new Request(
      "http://localhost:3000/api/usuarios?busca=Ana&estado=BLOQUEADA&limite=20&pagina=1",
      { headers: { cookie } },
    );
  const backend = vi.fn<typeof fetch>(async () =>
    Response.json({
      itens: [
        { ...usuario, empresaId: "44444444-4444-4444-8444-444444444444" },
      ],
      total: 1,
      pagina: 1,
      limite: 20,
    }),
  );
  expect(
    (await relayOperacionais(request(), "http://localhost:3333", alvo, backend))
      .status,
  ).toBe(503);
  expect(String(backend.mock.calls[0][0])).toContain(
    "busca=Ana&estado=BLOQUEADA",
  );
  for (const status of [401, 403, 404, 409]) {
    const response = await relayOperacionais(
      post(),
      "http://localhost:3333",
      alvo,
      async () => Response.json({ stack: "segredo" }, { status }),
    );
    expect(response.status).toBe(status);
    expect(JSON.stringify(await response.json())).not.toContain("segredo");
  }
});
test.each([
  "estado=ATIVA&estado=BLOQUEADA",
  "estado=INVALIDA",
  "pagina=0",
  "senha=segredo",
])("recusa query %s", async (query) => {
  const backend = vi.fn<typeof fetch>();
  const response = await relayOperacionais(
    new Request(`http://localhost:3000/api/usuarios?${query}`, {
      headers: { cookie },
    }),
    "http://localhost:3333",
    alvo,
    backend,
  );
  expect(response.status).toBe(400);
  expect(backend).not.toHaveBeenCalled();
});
test("só encaminha transferência autorizada no contexto de uma filial e com destino explícito", async () => {
  const destinoId = "44444444-4444-4444-8444-444444444444";
  const backend = vi.fn<typeof fetch>(async () =>
    Response.json({ ...usuario, filialId: destinoId }),
  );
  const response = await relayOperacionais(
    post({ filialDestinoId: destinoId }),
    "http://localhost:3333",
    { ...alvo, usuarioId: usuario.id, acao: "transferencia" },
    backend,
  );
  expect(response.status).toBe(200);
  expect(String(backend.mock.calls[0][0])).toContain(
    `/usuarios/${usuario.id}/transferencia`,
  );
  expect(
    (
      await relayOperacionais(
        post(cadastro),
        "http://localhost:3333",
        { empresaId, filialId: null },
        backend,
      )
    ).status,
  ).toBe(405);
});
