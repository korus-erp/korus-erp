import { afterEach, expect, test, vi } from "vitest";
import { GET } from "@/app/api/empresa/white-label/publicado/[tipo]/route";
import { SESSION_COOKIE } from "@/features/session/services/session-cookie";

vi.mock("./publicacao-http", () => ({
  basePublicacao: () => new URL("http://127.0.0.1:3333"),
}));

afterEach(() => vi.unstubAllGlobals());

test.each(["logo", "favicon"])("preserva MODULE_DISABLED na leitura autenticada de %s", async (tipo) => {
  const empresa = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const erro = {
    statusCode: 403,
    code: "MODULE_DISABLED",
    message: "Este módulo não está habilitado para a empresa.",
    requestId: "modulo-desabilitado",
  };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(erro, { status: 403 })));

  const request = new Request(`http://localhost:3000/api/empresa/white-label/publicado/${tipo}?empresa=${empresa}&versao=1`, {
    headers: { Cookie: `${SESSION_COOKIE}=${"a".repeat(43)}` },
  });
  const resposta = await GET(request, { params: Promise.resolve({ tipo }) });

  expect(resposta.status).toBe(403);
  expect(resposta.headers.get("cache-control")).toBe("private, no-store");
  await expect(resposta.json()).resolves.toEqual(erro);
});
