import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { MinhaContaScreen } from "./minha-conta-screen";

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const conta = { nome: "Ana", email: "ana@example.test", pendente: false };
test("organiza a conta em três seções com identidade e ações independentes", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ...conta, nome: "Ana Oliveira", pendente: true })));
  render(<MinhaContaScreen />);
  expect(await screen.findByRole("heading", { name: "Minha conta" })).toBeTruthy();
  for (const titulo of ["Dados pessoais", "Alteração de e-mail", "Segurança"])
    expect(screen.getByRole("heading", { name: titulo })).toBeTruthy();
  expect(screen.getByText("AO")).toBeTruthy();
  expect(screen.getByText("Aguardando confirmação")).toBeTruthy();
  for (const acao of ["Salvar nome", "Solicitar novos códigos", "Confirmar troca de e-mail", "Alterar senha"])
    expect(screen.getByRole("button", { name: acao })).toBeTruthy();
});
test("salva nome e atualiza o shell somente após confirmação", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json(conta))
    .mockResolvedValueOnce(Response.json({ nome: "Beatriz Silva" }));
  vi.stubGlobal("fetch", request);
  render(<MinhaContaScreen />);
  const nome = await screen.findByLabelText("Nome");
  fireEvent.change(nome, { target: { value: " Beatriz Silva " } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar nome" }));
  await screen.findByText("Nome atualizado com sucesso.");
  expect(screen.getByLabelText<HTMLInputElement>("Nome").value).toBe(
    "Beatriz Silva",
  );
  expect(router.refresh).toHaveBeenCalledOnce();
  expect(router.replace).not.toHaveBeenCalled();
});
test("confirmação divergente impede envio de senha e uma sessão expirada volta ao login", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json(conta))
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", request);
  render(<MinhaContaScreen />);
  for (const [label, value] of [
    ["Senha atual", "Senha1234"],
    ["Nova senha", "Outra1234"],
    ["Confirmar nova senha", "Outra1235"],
  ])
    fireEvent.change(await screen.findByLabelText(label), {
      target: { value },
    });
  fireEvent.click(screen.getByRole("button", { name: "Alterar senha" }));
  await screen.findByText("A confirmação deve ser igual à nova senha.");
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText("Confirmar nova senha"), {
    target: { value: "Outra1234" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Alterar senha" }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login"));
});
test("resposta perdida não reenvia a solicitação nem anuncia sucesso", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json(conta))
    .mockRejectedValueOnce(new TypeError())
    .mockResolvedValueOnce(Response.json({...conta,pendente:true}));
  vi.stubGlobal("fetch", request);
  render(<MinhaContaScreen />);
  fireEvent.change(await screen.findByLabelText("Novo e-mail"), {
    target: { value: "nova@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Senha atual para alterar e-mail"), {
    target: { value: "Senha1234" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Solicitar alteração de e-mail" }),
  );
  await screen.findByText(/Não foi possível confirmar o resultado/);
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("button",{name:"Solicitar alteração de e-mail"}).matches(":disabled")).toBe(true);
  expect(screen.queryByText(/Solicitação registrada/)).toBeNull();
  expect(screen.getByLabelText<HTMLInputElement>("Novo e-mail").value).toBe(
    "nova@example.test",
  );
  fireEvent.click(screen.getByRole("button",{name:"Consultar situação da conta"}));
  await screen.findByLabelText("Código do e-mail atual");
  expect(request.mock.calls.filter(([,options])=>options?.method==="POST")).toHaveLength(1);
});
