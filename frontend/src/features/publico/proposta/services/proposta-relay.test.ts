import { expect, test, vi } from "vitest";
import { relayLogoProposta, relayProposta } from "./proposta-relay";

const token = "a".repeat(43), id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const base = "http://127.0.0.1:3333";
const url = "http://localhost:3000/api/publico/ordens-servico/proposta";
const proposal = { propostaId: id, numeroVersao: 3, tipo: "ORCAMENTO", diagnostico: "Tela", itens: [{ descricao: "Tela", quantidade: 1, valorUnitario: "299.90" }], valorTotal: "299.90", condicoes: null, condicoesGarantia: null, terceirizacoes: [], expiraEm: "2026-11-18T12:00:00Z", cliente: { cpf: "não expor" } };
const get = (path = url, value = token) => new Request(path, { headers: { "X-OS-Token": value, Cookie: "korus_session=segredo" } });
const post = (body: unknown, origin = "http://localhost:3000") => new Request(`${url}/decisao`, { method: "POST", headers: { "X-OS-Token": token, Origin: origin, "Content-Type": "application/json", Cookie: "korus_session=segredo" }, body: JSON.stringify(body) });
test("GET público é apenas leitura, sem sessão ou token em URL, e remove campos extras", async () => {
  const backend = vi.fn().mockResolvedValue(Response.json(proposal));
  const response = await relayProposta(get(), base, backend);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
  expect((await response.json()).cliente).toBeUndefined();
  expect(String(backend.mock.calls[0][0])).toBe(`${base}/publico/ordens-servico/proposta`);
  expect(backend.mock.calls[0][1].method).toBe("GET");
  expect(backend.mock.calls[0][1].headers).toEqual({ "X-OS-Token": token });
});
test("POST encaminha versão exata e UUID, sem cookies; bloqueia CSRF e payload extra", async () => {
  const command = { chaveIdempotencia: id, numeroVersao: 3, tipo: "RECUSADA" };
  const backend = vi.fn().mockResolvedValue(Response.json({ decisaoId: id, numeroVersao: 3, situacao: "RECUSADA_AGUARDANDO_RETIRADA", repetido: false }, { status: 201 }));
  expect((await relayProposta(post(command), base, backend)).status).toBe(201);
  expect(String(backend.mock.calls[0][0])).toBe(`${base}/publico/ordens-servico/proposta/decisao`);
  expect(backend.mock.calls[0][1].headers).toEqual({ "X-OS-Token": token, Origin: "http://localhost:3000", "Content-Type": "application/json" });
  expect(JSON.parse(backend.mock.calls[0][1].body)).toEqual(command);
  const never = vi.fn();
  expect((await relayProposta(post(command, "https://other.test"), base, never)).status).toBe(403);
  expect((await relayProposta(post({ ...command, osId: id }), base, never)).status).toBe(400);
  expect((await relayProposta(get(`${url}?token=${token}`), base, never)).status).toBe(400);
  expect((await relayProposta(get(url, ""), base, never)).status).toBe(404);
  expect(never).not.toHaveBeenCalled();
});
test("POST preserva Origin exigido pelo backend e não transforma resposta 200 em sucesso", async () => {
  const command = { chaveIdempotencia: id, numeroVersao: 3, tipo: "AUTORIZADA" };
  const result = { decisaoId: id, numeroVersao: 3, situacao: "AUTORIZADA", repetido: false };
  const backend = vi.fn().mockImplementation((_url: URL, options: RequestInit) => options.headers && (options.headers as Record<string, string>).Origin === "http://localhost:3000"
    ? Response.json(result, { status: 201 }) : new Response(null, { status: 403 }));
  expect((await relayProposta(post(command), base, backend)).status).toBe(201);
  expect((await relayProposta(post(command), base, vi.fn().mockResolvedValue(Response.json(result)))).status).toBe(503);
});
test("links indisponíveis são indistintos; conflito permanece bloqueante", async () => {
  const unavailable = await relayProposta(get(), base, vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  expect(unavailable.status).toBe(404);
  expect(await unavailable.json()).toEqual({ code: "REQUEST_FAILED" });
  const conflict = await relayProposta(post({ chaveIdempotencia: id, numeroVersao: 3, tipo: "AUTORIZADA" }), base, vi.fn().mockResolvedValue(new Response(null, { status: 409 })));
  expect(conflict.status).toBe(409);
});

test("repassa apenas a projeção publicada permitida na consulta da proposta", async () => {
  const temaPublicado = {
    versao: 7, temLogo: true, temFavicon: true, chaveObjeto: "privado",
    tema: { nome: "Loja A", primaria: "#42D674", secundaria: "#0F172A", cabecalho: "PADRAO", cantos: "RETOS" },
    tokens: { primariaForte: "#339D5E", textoPrimario: "#000000", fundoCabecalho: "#FFFFFF", textoCabecalho: "#000000" },
  };
  const upstream = vi.fn().mockResolvedValue(Response.json({ ...proposal, temaPublicado }));
  const response = await relayProposta(get(), base, upstream);
  const data = await response.json();
  expect(data.temaPublicado).toEqual({
    versao: 7, temLogo: true, temFavicon: false, tema: temaPublicado.tema, tokens: temaPublicado.tokens,
  });
});

test("busca somente o logo da versão solicitada com o link no cabeçalho", async () => {
  const backend = vi.fn().mockResolvedValue(new Response("imagem", { headers: { "Content-Type": "image/png" } }));
  const response = await relayLogoProposta(get(`${url}/logo?versao=7`), base, backend);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
  expect(String(backend.mock.calls[0][0])).toBe(`${base}/publico/ordens-servico/proposta/logo?versao=7`);
  expect(backend.mock.calls[0][1].headers).toEqual({ "X-OS-Token": token });
  expect((await relayLogoProposta(get(`${url}/logo?versao=7&token=${token}`), base, backend)).status).toBe(404);
  expect(backend).toHaveBeenCalledOnce();
});
