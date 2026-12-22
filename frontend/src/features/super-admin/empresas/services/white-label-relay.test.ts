import { expect, it } from "vitest";
import { relayWhiteLabel } from "./white-label-relay";

it("preserva a resposta modular e impede edição com origem divergente", async () => {
  const id = "a1b4ff10-65af-40ca-b167-8dca2efffb15";
  const url = `https://korus.test/api/super-admin/empresas/${id}/white-label/publicar`;
  const headers = { "Content-Type": "application/json", Cookie: `korus_session=${"a".repeat(43)}` };
  let encaminhadas = 0;
  const backend: typeof fetch = async () => {
    encaminhadas++;
    return Response.json({
      statusCode: 403, code: "MODULE_DISABLED", message: "Este módulo não está habilitado para a empresa.", requestId: "1",
    }, { status: 403 });
  };
  const recusada = await relayWhiteLabel(new Request(url, {
    method: "POST", headers: { ...headers, Origin: "https://outro.test" }, body: '{"revisao":1}',
  }), id, ["publicar"], "https://api.korus.test", backend);
  expect(recusada.status).toBe(403);
  expect(encaminhadas).toBe(0);
  const desabilitada = await relayWhiteLabel(new Request(url, {
    method: "POST", headers: { ...headers, Origin: "https://korus.test" }, body: '{"revisao":1}',
  }), id, ["publicar"], "https://api.korus.test", backend);
  expect(encaminhadas).toBe(1);
  expect(desabilitada.status).toBe(403);
  expect((await desabilitada.json()).code).toBe("MODULE_DISABLED");
});
