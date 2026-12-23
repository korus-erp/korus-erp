import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { POST } from "@/app/api/auth/login/route";
import { POST as logoutPOST } from "@/app/api/auth/logout/route";
import LoginPage from "@/app/login/page";

const secret = "ab".repeat(32);
const cookie = `korus_session=${"a".repeat(43)}; Path=/; HttpOnly; SameSite=Lax`;

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function request() {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("LOGIN_RATE_LIMIT_ENABLED", "true");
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

test("login mantém a marca Korus e o erro neutro nos três casos de conta", async () => {
  const requisicao = request();
  const respostas: { status: number; corpo: unknown; sessao: string | null }[] = [];
  const upstream = vi.fn().mockImplementation(() => Promise.resolve(Response.json({
    statusCode: 401, code: "AUTHENTICATION", message: "Autenticação necessária ou inválida.", requestId: "sintetico",
  }, { status: 401 })));
  vi.stubGlobal("fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    if (url !== "/api/auth/login") return upstream(url, init);
    const resposta = await POST(new Request(requisicao.url, { ...init, headers: requisicao.headers }));
    respostas.push({ status: resposta.status, corpo: await resposta.clone().json(), sessao: resposta.headers.get("set-cookie") });
    return resposta;
  });
  render(<LoginPage />);
  const logos = () => screen.getAllByRole("img", { name: "Korus" }).map((imagem) => imagem.getAttribute("src"));
  const marcaKorus = logos();
  expect(marcaKorus.every((url) => url?.includes("korus-extenso"))).toBe(true);

  for (const email of ["gerente@empresa.test", "super-admin@korus.test", "inexistente@teste.com"]) {
    fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: email } });
    fireEvent.change(screen.getByLabelText("Senha"), { target: { value: "SenhaInvalida123" } });
    expect(logos()).toEqual(marcaKorus);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Entrar na plataforma" })); });
    expect(logos()).toEqual(marcaKorus);
    expect(screen.getByRole("alert").textContent).toBe("E-mail ou senha inválidos.");
  }

  expect(respostas).toEqual(Array.from({ length: 3 }, () => ({ status: 401, corpo: { code: "INVALID_CREDENTIALS" }, sessao: null })));
  expect(upstream.mock.calls.map(([, init]) => JSON.parse(init.body).email)).toEqual([
    "gerente@empresa.test", "super-admin@korus.test", "inexistente@teste.com",
  ]);
});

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

test("route handlers reais permitem login e logout em desenvolvimento local isolado sem proxy externo e rejeitam em ambiente não autorizado", async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("LOGIN_RATE_LIMIT_ENABLED", "false");
  vi.stubEnv("KORUS_BACKEND_URL", "http://127.0.0.1:3333");
  vi.stubEnv("KORUS_PUBLIC_BACKEND_URL", "http://127.0.0.1:3333");
  vi.stubEnv("AUTH_TRUSTED_ORIGINS", "http://localhost:3000");
  vi.stubEnv("AUTH_COOKIE_SECURE", "false");
  vi.stubEnv("BFF_IP_SOURCE", "");
  vi.stubEnv("BFF_PROXY_SECRET", "");

  const identity = { usuarioId: "user-dev", perfil: "SUPER_ADMIN", empresaId: null, filialId: null };
  const clearedCookie = "korus_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax";
  const upstream = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json(identity, { headers: { "Set-Cookie": cookie } }))
    .mockResolvedValueOnce(new Response(null, { status: 204, headers: { "Set-Cookie": clearedCookie } }));
  vi.stubGlobal("fetch", upstream);

  const directLoginRequest = () =>
    new Request("http://localhost:3000/api/auth/login", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ email: "dev@korus.local", senha: "Senha123" }),
    });

  const invalid = await POST(directLoginRequest());
  expect(invalid.status).toBe(401);
  expect(await invalid.json()).toEqual({ code: "INVALID_CREDENTIALS" });

  const valid = await POST(directLoginRequest());
  expect(valid.status).toBe(200);
  expect(valid.headers.get("Set-Cookie")).toBe(cookie);
  expect(await valid.json()).toEqual(identity);
  const forwardedHeaders = new Headers(upstream.mock.calls[1][1]?.headers);
  expect(forwardedHeaders.get("x-korus-bff")).toBeNull();
  expect(forwardedHeaders.get("x-korus-bff-secret")).toBeNull();
  expect(forwardedHeaders.get("x-korus-client-ip")).toBeNull();

  const logoutResponse = await logoutPOST(
    new Request("http://localhost:3000/api/auth/logout", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        cookie: `korus_session=${"a".repeat(43)}`,
      },
    }),
  );
  expect(logoutResponse.status).toBe(204);
  expect(logoutResponse.headers.get("Set-Cookie")).toBe(clearedCookie);

  vi.stubEnv("VERCEL", "1");
  const rejected = await POST(directLoginRequest());
  expect(rejected.status).toBe(503);
  expect(rejected.headers.get("Retry-After")).toBe("30");
  expect(upstream).toHaveBeenCalledTimes(3);
});
