import { afterEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/auth/minha-conta/[[...acao]]/route";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("encaminha a identidade confiável do cliente e exige cookie seguro na limpeza", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("KORUS_BACKEND_URL", "https://api.example.test");
  vi.stubEnv("BFF_PROXY_SECRET", "b".repeat(64));
  vi.stubEnv("LOGIN_RATE_LIMIT_ENABLED", "true");
  vi.stubEnv("BFF_IP_SOURCE", "vercel");
  vi.stubEnv("BFF_IP_TOPOLOGY_VERIFIED", "true");
  vi.stubEnv("VERCEL", "1");
  const origin = "https://app.example.test";
  const makeRequest = (sourceHeaders: Record<string, string>) => new Request(`${origin}/api/auth/minha-conta/senha`, {
    method: "POST",
    headers: { origin, cookie: `korus_session=${"a".repeat(43)}`, "content-type": "application/json", ...sourceHeaders },
    body: JSON.stringify({ senhaAtual: "senha de teste", novaSenha: "nova senha de teste" }),
  });
  const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", send);
  const params = { params: Promise.resolve({ acao: ["senha"] }) };

  const indisponivel = await POST(makeRequest({}), params);
  expect(indisponivel.status).toBe(503);
  expect(indisponivel.headers.get("Retry-After")).toBe("30");
  expect(send).not.toHaveBeenCalled();

  const resposta = await POST(makeRequest({ "x-forwarded-for": "192.0.2.11" }), params);
  expect(resposta.status).toBe(204);
  expect(resposta.headers.get("Set-Cookie")).toContain("Secure");
  expect(String(send.mock.calls[0][0])).toBe("https://api.example.test/auth/minha-conta/senha");
  const encaminhados = new Headers(send.mock.calls[0][1]?.headers);
  expect(encaminhados.get("x-korus-client-ip")).toBe("192.0.2.11");
  expect(encaminhados.get("x-korus-bff")).toBe("1");
  expect(encaminhados.has("x-forwarded-for")).toBe(false);
});
