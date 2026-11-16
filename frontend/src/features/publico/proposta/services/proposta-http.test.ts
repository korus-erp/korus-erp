import { expect, test, vi } from "vitest";
import { consultarProposta, decidirProposta } from "./proposta-http";

const token = "a".repeat(43), id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const proposal = { propostaId: id, numeroVersao: 2, tipo: "PRECO_ACORDADO", diagnostico: "Tela", itens: [], valorTotal: "199.90", condicoes: null, condicoesGarantia: null, terceirizacoes: [], expiraEm: "2026-11-18T12:00:00Z" };
test("consulta pública usa somente header e não envia cookie ou POST", async () => {
  const request = vi.fn().mockResolvedValue(Response.json(proposal));
  expect((await consultarProposta(token, request)).numeroVersao).toBe(2);
  expect(request.mock.calls[0][0]).toBe("/api/publico/ordens-servico/proposta");
  expect(request.mock.calls[0][1]).toMatchObject({ method: "GET", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", headers: { "X-OS-Token": token } });
  expect(request.mock.calls[0][1].body).toBeUndefined();
});
test("decisão exige resposta da mesma versão e erro de conflito bloqueia", async () => {
  const command = { chaveIdempotencia: id, numeroVersao: 2, tipo: "AUTORIZADA" } as const;
  const request = vi.fn().mockResolvedValueOnce(Response.json({ decisaoId: id, numeroVersao: 2, situacao: "AUTORIZADA", repetido: false }, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ decisaoId: id, numeroVersao: 3, situacao: "AUTORIZADA", repetido: false }, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ decisaoId: id, numeroVersao: 2, situacao: "AUTORIZADA", repetido: false }))
    .mockResolvedValueOnce(new Response(null, { status: 409 }));
  expect((await decidirProposta(token, command, request)).numeroVersao).toBe(2);
  expect(request.mock.calls[0][0]).toBe("/api/publico/ordens-servico/proposta/decisao");
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual(command);
  await expect(decidirProposta(token, command, request)).rejects.toMatchObject({ kind: "incerto" });
  await expect(decidirProposta(token, command, request)).rejects.toMatchObject({ kind: "incerto" });
  await expect(decidirProposta(token, command, request)).rejects.toMatchObject({ kind: "conflito" });
});
test("timeout e resposta de erro não são apresentados como decisão concluída", async () => {
  const command = { chaveIdempotencia: id, numeroVersao: 2, tipo: "AUTORIZADA" } as const;
  const request = vi.fn().mockRejectedValueOnce(new Error("timeout"))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(decidirProposta(token, command, request)).rejects.toMatchObject({ kind: "incerto" });
  await expect(decidirProposta(token, command, request)).rejects.toMatchObject({ kind: "incerto" });
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual(command);
  expect(JSON.parse(request.mock.calls[1][1].body)).toEqual(command);
});
