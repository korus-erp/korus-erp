// @vitest-environment node
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { relayAnexos } from "./anexos-relay";
const origin = "https://korus.test",
  backend = "https://api.test";
const osId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  filial = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const empresa = "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  anexo = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const token = "t".repeat(43),
  url = origin + "/api/anexos?filialId=" + filial;
const identity = {
  usuarioId: osId,
  perfil: "OPERACIONAL",
  empresaId: empresa,
  filialId: filial,
};
it("encaminha o multipart de 10 MB intacto pela rota privada e usa somente o cookie de sessão", async () => {
  const form = new FormData();
  form.set(
    "arquivo",
    new Blob([new Uint8Array(10_000_000)], { type: "image/png" }),
    "teste.png",
  );
  const multipart = new Response(form);
  const body = await multipart.arrayBuffer();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(identity))
    .mockImplementationOnce(async (target, options) => {
      expect(String(target)).toBe(
        backend +
          "/empresas/" +
          empresa +
          "/filiais/" +
          filial +
          "/ordens-servico/" +
          osId +
          "/anexos",
      );
      expect(new Headers(options?.headers).get("cookie")).toBe(
        "korus_session=" + token,
      );
      expect((await new Response(options?.body).arrayBuffer()).byteLength).toBe(
        body.byteLength,
      );
      return Response.json({ id: anexo }, { status: 201 });
    });
  const req = new Request(url, {
    method: "POST",
    headers: {
      origin,
      cookie: "outro=1; korus_session=" + token,
      "content-length": String(body.byteLength),
      "content-type": multipart.headers.get("content-type")!,
    },
    body,
  });
  expect((await relayAnexos(req, backend, osId, [], fetcher)).status).toBe(201);
});
it("protege a origem, a rota e o limite total antes de encaminhar bytes", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(identity));
  const headers = {
    origin,
    cookie: "korus_session=" + token,
    "content-type": "multipart/form-data; boundary=s",
    "content-length": "10016385",
  };
  expect(
    (
      await relayAnexos(
        new Request(url, { method: "POST", headers, body: "x" }),
        backend,
        osId,
        [],
        fetcher,
      )
    ).status,
  ).toBe(413);
  expect(
    (
      await relayAnexos(
        new Request(url, {
          method: "POST",
          headers: { ...headers, origin: "https://outro.test" },
          body: "x",
        }),
        backend,
        osId,
        [],
        fetcher,
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await relayAnexos(
        new Request(url),
        backend,
        osId,
        ["../bucket", "download"],
        fetcher,
      )
    ).status,
  ).toBe(400);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("transmite o objeto autenticado com nome seguro e política de cache privada", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(identity))
    .mockResolvedValueOnce(
      new Response("abc", {
        headers: {
          "content-type": "application/pdf",
          "content-length": "3",
          "content-disposition": 'attachment; filename="privado"',
        },
      }),
    );
  const res = await relayAnexos(
    new Request(url, { headers: { cookie: "korus_session=" + token } }),
    backend,
    osId,
    [anexo, "download"],
    fetcher,
  );
  expect(await res.text()).toBe("abc");
  expect(res.headers.get("content-disposition")).toContain(anexo + ".pdf");
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(res.headers.get("content-security-policy")).toContain("sandbox");
});

beforeEach(() => vi.stubEnv("OS_ATTACHMENTS_ENABLED", "true"));
afterEach(() => vi.unstubAllEnvs());
it("bloqueia a feature desabilitada sem consultar sessão nem ler o corpo", async () => {
  vi.stubEnv("OS_ATTACHMENTS_ENABLED", "false");
  const fetcher = vi.fn();
  expect(
    (await relayAnexos(new Request(url), backend, osId, [], fetcher)).status,
  ).toBe(503);
  expect(fetcher).not.toHaveBeenCalled();
});
