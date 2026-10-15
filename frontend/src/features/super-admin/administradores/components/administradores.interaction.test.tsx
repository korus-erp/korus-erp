import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { DEFAULT_EMPRESAS_QUERY } from "../../empresas/model/empresa-list-item";
import { EmpresasScreen } from "../../empresas/components/empresas-screen";
import { AdministradoresDialog } from "./administradores-dialog";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const company = { id: "b03c6164-29dd-48e1-a0b2-9c3552ef23d9", nomeFantasia: "Loja A", razaoSocial: "Loja A Ltda",
  cnpj: "11222333000181", status: "ATIVA", createdAt: "2026-10-14T12:00:00.000Z", updatedAt: "2026-10-14T12:00:00.000Z" };
const companyB = { ...company, id: "c733db16-d3bd-4cfa-9c57-f0753baded20", nomeFantasia: "Loja B", razaoSocial: "Loja B Ltda" };
const first = { id: "014675bc-d16f-4d2d-b6a7-687996784c26", empresaId: company.id, nome: "Ana",
  email: "Ana@empresa.test", estado: "PENDENTE_ATIVACAO", habilitada: false,
  createdAt: "2026-10-14T12:00:00.000Z", updatedAt: "2026-10-14T12:00:00.000Z" };
const second = { ...first, id: "99999999-9999-4999-8999-999999999999", nome: "Bruna",
  email: "bruna@empresa.test", estado: "ATIVA", habilitada: true };
const blocked = { ...first, id: "88888888-8888-4888-8888-888888888888", nome: "Carla",
  email: "carla@empresa.test", estado: "BLOQUEADA" };
const missing = { ...first, id: "77777777-7777-4777-8777-777777777777", nome: "Dora",
  email: "dora@empresa.test" };

function page(items = [first], pagina = 1, total = items.length) {
  return { itens: items, total, pagina, limite: 20 };
}
function json(value: unknown, status = 200) { return Response.json(value, { status }); }
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function renderDialog(empresa = company) {
  const user = userEvent.setup();
  render(<AdministradoresDialog empresa={empresa} onClose={vi.fn()} onBackToCompany={vi.fn()} />);
  return user;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); router.replace.mockClear(); });

test("lista somente a empresa selecionada, distingue estados e pagina pelo backend", async () => {
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    urls.push(String(input));
    const pagina = new URL(String(input), "http://localhost").searchParams.get("pagina");
    return json(pagina === "2" ? page([blocked], 2, 21) : page([first, second], 1, 21));
  }));
  const user = renderDialog();
  expect(await screen.findByText("Ana")).toBeTruthy();
  expect(screen.getByText("Bruna")).toBeTruthy();
  expect(screen.getByText("Pendente de ativação")).toBeTruthy();
  expect(screen.getByText("Ativa")).toBeTruthy();
  expect(screen.getByText(/Loja A · Loja A Ltda/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Ir para a próxima página" }));
  expect(await screen.findByText("Carla")).toBeTruthy();
  expect(screen.getByText("Bloqueada")).toBeTruthy();
  expect(screen.getByText(/Página 2 de 2/)).toBeTruthy();
  expect(urls).toEqual([
    `/api/super-admin/empresas/${company.id}/administradores?pagina=1&limite=20`,
    `/api/super-admin/empresas/${company.id}/administradores?pagina=2&limite=20`,
  ]);
});

test("lista vazia e erro HTTP exibem estados próprios com repetição", async () => {
  let calls = 0;
  vi.stubGlobal("fetch", vi.fn(async () => ++calls === 1 ? new Response(null, { status: 500 }) : json(page([], 1, 0))));
  const user = renderDialog();
  expect(await screen.findByText("Não foi possível carregar os administradores")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
  expect(await screen.findByText("Nenhum administrador cadastrado")).toBeTruthy();
  expect(calls).toBe(2);
});

test("403 mantém a negativa visível e não oferece cadastro", async () => {
  const request = vi.fn(async () => new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", request);
  renderDialog();
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Seu perfil não permite consultar administradores.");
  expect(screen.queryByRole("button", { name: "Novo administrador" })).toBeNull();
  expect(screen.getByRole("button", { name: "Voltar à empresa" })).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
});

test("Dialog abre pelo teclado, mantém navegação interna e devolve foco após Escape", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json(page([first]))));
  function Host() {
    const [open, setOpen] = useState(false);
    return <>
      <button onClick={() => setOpen(true)}>Abrir administradores</button>
      {open && <AdministradoresDialog empresa={company} onClose={() => setOpen(false)} onBackToCompany={() => setOpen(false)} />}
    </>;
  }
  const user = userEvent.setup();
  render(<Host />);
  const opener = screen.getByRole("button", { name: "Abrir administradores" });
  opener.focus();
  await user.keyboard("{Enter}");
  const dialog = await screen.findByRole("dialog", { name: "Administradores da empresa" });
  await screen.findByText("Ana");
  expect(dialog.contains(document.activeElement)).toBe(true);
  await user.tab();
  expect(dialog.contains(document.activeElement)).toBe(true);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(document.activeElement).toBe(opener);
});

test("página vazia preserva total e oferece retorno à primeira página", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) =>
    json(String(input).includes("pagina=2") ? page([], 2, 21) : page([first], 1, 21))));
  const user = renderDialog();
  await screen.findByText("Ana");
  await user.click(screen.getByRole("button", { name: "Ir para a próxima página" }));
  expect(await screen.findByText("Nenhum administrador nesta página")).toBeTruthy();
  expect(screen.getByText(/0 de 21 administradores/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Voltar à primeira página" }));
  expect(await screen.findByText("Ana")).toBeTruthy();
});

test("resposta antiga de outra empresa não substitui a lista atual", async () => {
  const pendingA = deferred<Response>();
  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => String(input).includes(company.id)
    ? pendingA.promise : Promise.resolve(json(page([{ ...second, empresaId: companyB.id }])))));
  const props = { onClose: vi.fn(), onBackToCompany: vi.fn() };
  const view = render(<AdministradoresDialog empresa={company} {...props} />);
  view.rerender(<AdministradoresDialog empresa={companyB} {...props} />);
  expect(await screen.findByText("Bruna")).toBeTruthy();
  await act(async () => { pendingA.resolve(json(page([first]))); });
  expect(screen.queryByText("Ana")).toBeNull();
  expect(screen.getByText(/Loja B · Loja B Ltda/)).toBeTruthy();
});

test("cadastro valida campos, preserva dados no 409, impede envio duplo e reconsulta após 201", async () => {
  const pendingCreate = deferred<Response>();
  const listUrls: string[] = [];
  const posted: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      posted.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return posted.length === 1 ? new Response(null, { status: 409 }) : pendingCreate.promise;
    }
    listUrls.push(String(input));
    return json(listUrls.length === 1 ? page([first]) : page([second, first], 1, 2));
  }));
  const user = renderDialog();
  await screen.findByText("Ana");
  await user.click(screen.getByRole("button", { name: "Novo administrador" }));
  const submit = screen.getByRole("button", { name: "Cadastrar administrador" });
  await user.click(submit);
  expect((screen.getByRole("textbox", { name: "Nome" }) as HTMLInputElement).getAttribute("aria-invalid")).toBe("true");
  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Nome" }));
  expect(posted).toHaveLength(0);
  const name = screen.getByRole("textbox", { name: "Nome" }) as HTMLInputElement;
  const email = screen.getByRole("textbox", { name: "E-mail" }) as HTMLInputElement;
  await user.type(name, "Bruna");
  await user.click(submit);
  expect(document.activeElement).toBe(email);
  await user.type(email, "inválido");
  await user.click(submit);
  expect(posted).toHaveLength(0);
  await user.clear(email);
  await user.type(email, "Bruna@empresa.test");
  await user.click(submit);
  expect(await screen.findByText("Este e-mail já está cadastrado. Corrija o endereço e tente novamente.")).toBeTruthy();
  expect(name.value).toBe("Bruna");
  expect(email.value).toBe("Bruna@empresa.test");
  await user.clear(email);
  await user.type(email, "Nova@empresa.test");
  fireEvent.click(submit);
  await waitFor(() => expect(posted).toHaveLength(2));
  expect((submit as HTMLButtonElement).disabled).toBe(true);
  fireEvent.submit(submit.closest("form")!);
  expect(posted).toHaveLength(2);
  await act(async () => { pendingCreate.resolve(json({ id: second.id, empresaId: company.id, estado: "PENDENTE_ATIVACAO" }, 201)); });
  expect(await screen.findByText("Administrador cadastrado. Conta pendente de ativação.")).toBeTruthy();
  expect(await screen.findByText("Bruna")).toBeTruthy();
  expect(listUrls).toHaveLength(2);
  expect(posted[1]).toEqual({ nome: "Bruna", email: "Nova@empresa.test" });
  expect(screen.queryByText(/convite enviado/i)).toBeNull();
});

test("detalhe faz GET individual, mostra campos permitidos e trata 404", async () => {
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    urls.push(String(input));
    if (String(input).endsWith(`/${first.id}`)) return json(first);
    if (String(input).endsWith(`/${second.id}`)) return json(second);
    if (String(input).endsWith(`/${blocked.id}`)) return json(blocked);
    if (String(input).endsWith(`/${missing.id}`)) return new Response(null, { status: 404 });
    return json(page([first, second, blocked, missing]));
  }));
  const user = renderDialog();
  await screen.findByText("Ana");
  await user.click(screen.getByRole("button", { name: "Consultar administrador Ana" }));
  expect(await screen.findByText("Pendente de ativação")).toBeTruthy();
  expect(screen.getByText(first.id)).toBeTruthy();
  expect(screen.getByText(company.id)).toBeTruthy();
  expect(screen.getByText("Não")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Voltar aos administradores" }));
  await screen.findByText("Bruna");
  await user.click(screen.getByRole("button", { name: "Consultar administrador Bruna" }));
  expect(await screen.findByText("Sim")).toBeTruthy();
  expect(screen.getByText("Ativa")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Voltar aos administradores" }));
  await screen.findByText("Carla");
  await user.click(screen.getByRole("button", { name: "Consultar administrador Carla" }));
  expect(await screen.findByText(blocked.id)).toBeTruthy();
  expect(screen.getByText("Bloqueada")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Voltar aos administradores" }));
  await screen.findByText("Dora");
  await user.click(screen.getByRole("button", { name: "Consultar administrador Dora" }));
  expect(await screen.findByText("Administrador não encontrado nesta empresa.")).toBeTruthy();
  expect(urls).toContain(`/api/super-admin/empresas/${company.id}/administradores/${first.id}`);
});

test("detalhe antigo não substitui outra conta selecionada", async () => {
  const pendingFirst = deferred<Response>();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith(`/${first.id}`)) return pendingFirst.promise;
    if (String(input).endsWith(`/${second.id}`)) return json(second);
    return json(page([first, second]));
  }));
  const user = renderDialog();
  await screen.findByText("Ana");
  await user.click(screen.getByRole("button", { name: "Consultar administrador Ana" }));
  await user.click(screen.getByRole("button", { name: "Voltar aos administradores" }));
  await screen.findByText("Bruna");
  await user.click(screen.getByRole("button", { name: "Consultar administrador Bruna" }));
  expect(await screen.findByText(second.id)).toBeTruthy();
  await act(async () => { pendingFirst.resolve(json(first)); });
  expect(screen.getByText(second.id)).toBeTruthy();
  expect(screen.queryByText(first.id)).toBeNull();
});

test("gestão abre no detalhe da empresa e retorna ao mesmo cadastro", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/administradores")) return json(page([first]));
    if (url === `/api/super-admin/empresas/${company.id}`) return json(company);
    return json({ itens: [company], total: 1, pagina: 1, limite: 20 });
  }));
  const user = userEvent.setup();
  render(<EmpresasScreen initialQuery={DEFAULT_EMPRESAS_QUERY} />);
  await screen.findByText("Loja A");
  await user.click(screen.getByRole("button", { name: "Ações da empresa Loja A" }));
  await user.click(screen.getByRole("menuitem", { name: "Consultar e editar cadastro" }));
  await screen.findByRole("dialog", { name: "Detalhes da empresa" });
  await user.click(screen.getByRole("button", { name: "Administradores" }));
  expect(await screen.findByRole("dialog", { name: "Administradores da empresa" })).toBeTruthy();
  await screen.findByText("Ana");
  await user.click(screen.getByRole("button", { name: "Voltar à empresa" }));
  expect(await screen.findByRole("dialog", { name: "Detalhes da empresa" })).toBeTruthy();
  expect(within(screen.getByRole("dialog")).getByText("Loja A Ltda")).toBeTruthy();
});
