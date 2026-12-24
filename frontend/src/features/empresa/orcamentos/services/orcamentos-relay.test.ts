import { expect, test, vi } from "vitest";
import { relayOrcamentos } from "./orcamentos-relay";
const base = "http://localhost:3000";
const params = {
  empresaId: crypto.randomUUID(),
  filialId: crypto.randomUUID(),
};
const request = (origin = base) =>
  new Request(base + "/api/empresa", {
    method: "POST",
    headers: {
      origin,
      cookie: "korus_session=" + "a".repeat(43),
      "content-type": "application/json",
    },
    body: "{}",
  });
test("rejeita origem externa e caminhos fora do contrato antes de enviar a sessão", async () => {
  const enviar = vi.fn();
  expect(
    (
      await relayOrcamentos(
        request("http://localhost:4000"),
        base,
        params,
        enviar,
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await relayOrcamentos(
        request(),
        base,
        { ...params, recurso: ["pdf"] },
        enviar,
      )
    ).status,
  ).toBe(404);
  expect(enviar).not.toHaveBeenCalled();
});
test("protege a seleção do catálogo e preserva MODULE_DISABLED sem cache", async () => {
  const enviar = vi.fn(async () =>
    Response.json(
      {
        statusCode: 403,
        code: "MODULE_DISABLED",
        message: "Módulo indisponível.",
        requestId: "r1",
      },
      { status: 403 },
    ),
  );
  const resposta = await relayOrcamentos(
    request(),
    base,
    { ...params, recurso: ["produtos"] },
    enviar,
  );
  expect(resposta.status).toBe(403);
  expect(resposta.headers.get("cache-control")).toContain("no-store");
  expect((await resposta.json()).code).toBe("MODULE_DISABLED");
  expect(enviar).toHaveBeenCalledWith(
    new URL(
      base +
        "/empresas/" +
        params.empresaId +
        "/filiais/" +
        params.filialId +
        "/orcamentos/produtos",
    ),
    expect.objectContaining({ method: "POST", cache: "no-store" }),
  );
});
