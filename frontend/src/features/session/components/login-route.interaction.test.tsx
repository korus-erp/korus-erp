import { afterEach, expect, test, vi } from "vitest";
import { POST } from "@/app/api/auth/login/route";

const secret = "ab".repeat(32);
const cookie = `korus_session=${"a".repeat(43)}; Path=/; HttpOnly; SameSite=Lax`;

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function request() {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("KORUS_BACKEND_URL", "http://127.0.0.1:3333");
  vi.stubEnv("BFF_IP_SOURCE", "local-proxy");
  vi.stubEnv("BFF_PROXY_SECRET", secret);
  return new Request("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: {
      origin: "http://localhost:3000", "content-type": "application/json",
      "x-korus-local-secret": secret, "x-korus-local-ip": "192.0.2.1",
    },
    body: JSON.stringify({ email: "pessoa@teste.com", senha: "Senha123" }),
  });
}

// The actual route and relay run together; only the upstream transport is a
// fixture. This is not a running Next server or verification of provider ingress.
test.each([[429, "300"], [503, "30"], [503, "600"]])(
  "route handler real preserva %s e Retry-After %s", async (status, retry) => {
    const upstream = vi.fn().mockResolvedValue(Response.json({ requestId: "upstream-1" }, {
      status, headers: { "Retry-After": retry, "Set-Cookie": cookie },
    }));
    vi.stubGlobal("fetch", upstream);
    const response = await POST(request());
    expect(response.status).toBe(status);
    expect(response.headers.get("Retry-After")).toBe(retry);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Set-Cookie")).toBeNull();
    expect(await response.json()).toMatchObject({ statusCode: status, requestId: "upstream-1" });
    expect(String(upstream.mock.calls[0][0])).toBe("http://127.0.0.1:3333/auth/login");
    expect(upstream).toHaveBeenCalledTimes(1);
  },
);

test("route handler real mantém falha de transporte sem prazo e sucesso com cookie", async () => {
  const identity = { usuarioId: "user-1", perfil: "SUPER_ADMIN", empresaId: null, filialId: null };
  const upstream = vi.fn().mockRejectedValueOnce(new Error("rede"))
    .mockResolvedValueOnce(Response.json(identity, { headers: { "Set-Cookie": cookie } }));
  vi.stubGlobal("fetch", upstream);
  const failure = await POST(request());
  expect(failure.status).toBe(503);
  expect(failure.headers.get("Retry-After")).toBeNull();
  const success = await POST(request());
  expect(success.status).toBe(200);
  expect(success.headers.get("Set-Cookie")).toBe(cookie);
  expect(await success.json()).toEqual(identity);
  expect(upstream).toHaveBeenCalledTimes(2);
});
