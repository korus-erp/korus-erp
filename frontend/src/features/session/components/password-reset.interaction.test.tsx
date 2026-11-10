import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { PasswordRecoveryForm } from "./password-recovery-form";
import { NewPasswordForm } from "./new-password-form";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

test("envia recuperação uma vez e exibe resposta neutra sem afirmar envio de e-mail", async () => {
  let complete!: (value: Response) => void;
  const request = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        complete = resolve;
      }),
  );
  vi.stubGlobal("fetch", request);
  render(<PasswordRecoveryForm backendUrl="http://localhost:3333" />);
  fireEvent.change(screen.getByLabelText("E-mail"), {
    target: { value: "pessoa@empresa.test" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Enviar instruções" }));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  expect(
    screen
      .getByRole("button", { name: "Enviando..." })
      .hasAttribute("disabled"),
  ).toBe(true);
  complete(
    new Response(JSON.stringify({ estado: "RECEBIDO" }), { status: 202 }),
  );
  expect(await screen.findByRole("status")).toHaveProperty(
    "textContent",
    expect.stringContaining("Se a conta estiver apta"),
  );
});

test("redefine com token do fragmento, limpa o segredo da URL e encaminha ao login", async () => {
  const token = "a".repeat(43);
  window.history.replaceState(null, "", `/nova-senha#token=${token}`);
  const request = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ estado: "REDEFINIDA" }), { status: 200 }),
    );
  vi.stubGlobal("fetch", request);
  render(<NewPasswordForm backendUrl="http://localhost:3333" />);
  fireEvent.change(screen.getByLabelText("Nova senha"), {
    target: { value: "SenhaNova123" },
  });
  fireEvent.change(screen.getByLabelText("Confirme a nova senha"), {
    target: { value: "SenhaNova123" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Redefinir senha" }));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
    token,
    senha: "SenhaNova123",
  });
  expect(await screen.findByRole("status")).toHaveProperty(
    "textContent",
    expect.stringContaining("Senha redefinida"),
  );
  expect(window.location.hash).toBe("");
  expect(
    screen.getByRole("link", { name: "Ir para o login" }).getAttribute("href"),
  ).toBe("/login");
});

test("preserva o e-mail após falha e permite tentar novamente", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ estado: "RECEBIDO" }), { status: 202 }),
    );
  vi.stubGlobal("fetch", request);
  render(<PasswordRecoveryForm backendUrl="http://localhost:3333" />);
  const email = screen.getByLabelText("E-mail") as HTMLInputElement;
  fireEvent.change(email, { target: { value: "pessoa@empresa.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar instruções" }));
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    expect.stringContaining("Tente novamente"),
  );
  expect(email.value).toBe("pessoa@empresa.test");
  fireEvent.click(screen.getByRole("button", { name: "Enviar instruções" }));
  expect(await screen.findByRole("status")).toHaveProperty(
    "textContent",
    expect.stringContaining("Se a conta estiver apta"),
  );
});

test("rejeita e-mail sem domínio e mostra mensagem de e-mail para rejeição HTTP", async () => {
  const request = vi
    .fn()
    .mockResolvedValue(new Response(null, { status: 400 }));
  vi.stubGlobal("fetch", request);
  render(<PasswordRecoveryForm backendUrl="http://localhost:3333" />);
  fireEvent.change(screen.getByLabelText("E-mail"), {
    target: { value: "a@b" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Enviar instruções" }));
  expect(screen.getByText("Informe um e-mail válido.")).toBeTruthy();
  expect(request).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("E-mail"), {
    target: { value: "pessoa@empresa.test" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Enviar instruções" }));
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "Informe um e-mail válido.",
  );
});

test("sem token não exibe formulário nem envia a senha", () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  render(<NewPasswordForm backendUrl="http://localhost:3333" />);
  expect(screen.getByRole("alert").textContent).toContain("link completo");
  expect(screen.queryByRole("button", { name: "Redefinir senha" })).toBeNull();
  expect(request).not.toHaveBeenCalled();
});

test("apresenta limite de tentativas e preserva os campos da nova senha", async () => {
  window.history.replaceState(null, "", `/nova-senha#token=${"a".repeat(43)}`);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(null, { status: 429 })),
  );
  render(<NewPasswordForm backendUrl="http://localhost:3333" />);
  fireEvent.change(screen.getByLabelText("Nova senha"), {
    target: { value: "SenhaNova123" },
  });
  fireEvent.change(screen.getByLabelText("Confirme a nova senha"), {
    target: { value: "SenhaNova123" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Redefinir senha" }));
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    expect.stringContaining("Aguarde um minuto"),
  );
  expect((screen.getByLabelText("Nova senha") as HTMLInputElement).value).toBe(
    "SenhaNova123",
  );
});
