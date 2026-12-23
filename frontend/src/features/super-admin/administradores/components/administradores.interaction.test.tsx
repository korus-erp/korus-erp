import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { EmpresaDetailScreen } from "../../empresas/components/empresa-detail-screen";
import { AdministradorCreateScreen } from "./administrador-create-screen";
import { AdministradorDetailScreen } from "./administrador-detail-screen";
import { AdministradoresSection } from "./administradores-section";
import { ToastProvider } from "@/components/ui/toast";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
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
function renderSection(empresa = company) {
  const user = userEvent.setup();
  render(<AdministradoresSection empresa={empresa} returnHref="/admin/empresas" />);
  return user;
}

afterEach(() => { cleanup(); window.sessionStorage.clear(); vi.unstubAllGlobals(); router.push.mockClear(); router.replace.mockClear(); });

test("lista somente a empresa selecionada, distingue estados e pagina pelo backend", async () => {
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    urls.push(String(input));
    const pagina = new URL(String(input), "http://localhost").searchParams.get("pagina");
    return json(pagina === "2" ? page([blocked], 2, 21) : page([first, second], 1, 21));
  }));
  const user = renderSection();
  expect(await screen.findByText("Ana")).toBeTruthy();
  expect(screen.getByText("Bruna")).toBeTruthy();
  expect(screen.getByText("Pendente de ativação")).toBeTruthy();
  expect(screen.getByText("Ativa")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Próxima" }));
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
  const user = renderSection();
  expect(await screen.findByText("Não foi possível carregar os administradores")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
  expect(await screen.findByText("Nenhum administrador cadastrado")).toBeTruthy();
  expect(calls).toBe(2);
});

test("403 mantém a negativa visível e não oferece cadastro", async () => {
  const request = vi.fn(async () => new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", request);
  renderSection();
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Seu perfil não permite consultar administradores.");
  expect(screen.queryByRole("link", { name: "Novo administrador" })).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

test("Dialog de confirmação abre pelo teclado, mantém navegação interna e devolve foco após Escape", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === `/api/super-admin/empresas/${company.id}`) return json(company);
    if (url.endsWith(`/${first.id}/convite`)) return json({ estado: null, podeSolicitar: true });
    return json(first);
  }));
  const user = userEvent.setup();
  render(<AdministradorDetailScreen empresaId={company.id} usuarioId={first.id} returnHref="/admin/empresas" />);
  const opener = await screen.findByRole("button", { name: "Solicitar convite" });
  opener.focus();
  await user.keyboard("{Enter}");
  const dialog = await screen.findByRole("dialog", { name: "Solicitar convite de acesso?" });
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
  const user = renderSection();
  await screen.findByText("Ana");
  await user.click(screen.getByRole("button", { name: "Próxima" }));
  expect(await screen.findByText("Nenhum administrador nesta página")).toBeTruthy();
  expect(screen.getByText(/0 de 21 administradores/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Voltar à primeira página" }));
  expect(await screen.findByText("Ana")).toBeTruthy();
});

test("resposta antiga de outra empresa não substitui a lista atual", async () => {
  const pendingA = deferred<Response>();
  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => String(input).includes(company.id)
    ? pendingA.promise : Promise.resolve(json(page([{ ...second, empresaId: companyB.id }])))));
  const view = render(<AdministradoresSection empresa={company} returnHref="/admin/empresas" />);
  view.rerender(<AdministradoresSection empresa={companyB} returnHref="/admin/empresas" />);
  expect(await screen.findByText("Bruna")).toBeTruthy();
  await act(async () => { pendingA.resolve(json(page([first]))); });
  expect(screen.queryByText("Ana")).toBeNull();
  expect(screen.getByText("Bruna")).toBeTruthy();
});

test("cadastro valida campos, preserva dados no 409, impede envio duplo e navega sem enviar convite", async () => {
  const pendingCreate = deferred<Response>();
  const posted: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      posted.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return posted.length === 1 ? new Response(null, { status: 409 }) : pendingCreate.promise;
    }
    return json(company);
  }));
  const user = userEvent.setup();
  render(<AdministradorCreateScreen empresaId={company.id} returnHref="/admin/empresas" />);
  await screen.findByRole("textbox", { name: "Empresa" });
  const submit = screen.getByRole("button", { name: "Cadastrar administrador" });
  await user.click(submit);
  const name = screen.getByRole("textbox", { name: "Nome completo" }) as HTMLInputElement;
  const email = screen.getByRole("textbox", { name: "E-mail" }) as HTMLInputElement;
  expect(name.getAttribute("aria-invalid")).toBe("true");
  expect(document.activeElement).toBe(name);
  expect(posted).toHaveLength(0);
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
  await waitFor(() => expect(router.push).toHaveBeenCalledWith(
    `/admin/empresas/${company.id}/administradores/${second.id}?retorno=%2Fadmin%2Fempresas`,
  ));
  expect(posted[1]).toEqual({ nome: "Bruna", email: "Nova@empresa.test" });
  expect(screen.queryByText(/convite enviado/i)).toBeNull();
});

test("detalhe faz GET individual, mostra campos permitidos e trata 404", async () => {
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    urls.push(url);
    if (url === `/api/super-admin/empresas/${company.id}`) return json(company);
    if (url.endsWith("/convite")) return json({ estado: null, podeSolicitar: true });
    if (url.endsWith(`/${first.id}`)) return json(first);
    if (url.endsWith(`/${second.id}`)) return json(second);
    if (url.endsWith(`/${blocked.id}`)) return json(blocked);
    if (url.endsWith(`/${missing.id}`)) return new Response(null, { status: 404 });
    throw Error(`Rota inesperada: ${url}`);
  }));
  const view = render(<AdministradorDetailScreen key={first.id} empresaId={company.id} usuarioId={first.id} returnHref="/admin/empresas" />);
  expect(await screen.findByRole("heading", { name: "Ana" })).toBeTruthy();
  expect(screen.getAllByText("Pendente de ativação").length).toBeGreaterThan(0);
  expect(screen.getByText("Ana@empresa.test")).toBeTruthy();

  view.rerender(<AdministradorDetailScreen key={second.id} empresaId={company.id} usuarioId={second.id} returnHref="/admin/empresas" />);
  expect(await screen.findByRole("heading", { name: "Bruna" })).toBeTruthy();
  expect(screen.getAllByText("Ativa").length).toBeGreaterThan(0);

  view.rerender(<AdministradorDetailScreen key={blocked.id} empresaId={company.id} usuarioId={blocked.id} returnHref="/admin/empresas" />);
  expect(await screen.findByRole("heading", { name: "Carla" })).toBeTruthy();
  expect(screen.getAllByText("Bloqueada").length).toBeGreaterThan(0);

  view.rerender(<AdministradorDetailScreen key={missing.id} empresaId={company.id} usuarioId={missing.id} returnHref="/admin/empresas" />);
  expect(await screen.findByText("Administrador não encontrado nesta empresa.")).toBeTruthy();
  expect(urls).toContain(`/api/super-admin/empresas/${company.id}/administradores/${first.id}`);
});

test("detalhe antigo não substitui outra conta selecionada", async () => {
  const pendingFirst = deferred<Response>();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === `/api/super-admin/empresas/${company.id}`) return json(company);
    if (url.endsWith("/convite")) return json({ estado: null, podeSolicitar: true });
    if (url.endsWith(`/${first.id}`)) return pendingFirst.promise;
    if (url.endsWith(`/${second.id}`)) return json(second);
    throw Error(`Rota inesperada: ${url}`);
  }));
  const view = render(<AdministradorDetailScreen empresaId={company.id} usuarioId={first.id} returnHref="/admin/empresas" />);
  view.rerender(<AdministradorDetailScreen empresaId={company.id} usuarioId={second.id} returnHref="/admin/empresas" />);
  expect(await screen.findByRole("heading", { name: second.nome })).toBeTruthy();
  await act(async () => { pendingFirst.resolve(json(first)); });
  expect(screen.getByRole("heading", { name: second.nome })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: first.nome })).toBeNull();
});

test("detalhe da empresa exibe administradores reais e liga às páginas próprias preservando retorno", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith(`/${first.id}`)) return json(first);
    if (url.includes("/administradores")) return json(page([first]));
    if (url === `/api/super-admin/empresas/${company.id}`) return json(company);
    return json(company);
  }));
  render(<EmpresaDetailScreen id={company.id} />);
  await screen.findByRole("heading", { name: "Detalhes da empresa" });
  await screen.findByText("Ana");
  expect(screen.getByRole("link", { name: "Ver usuário administrador Ana" }).getAttribute("href"))
    .toContain(`/admin/empresas/${company.id}/administradores/${first.id}`);
  expect(screen.getByRole("link", { name: "Novo administrador" }).getAttribute("href"))
    .toContain(`/admin/empresas/${company.id}/administradores/novo`);
  expect(screen.getAllByText("Loja A Ltda").length).toBeGreaterThan(0);
});

test("voltar do cadastro de administrador confirma descarte e preserva o retorno", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json(company)));
  const user = userEvent.setup();
  render(<AdministradorCreateScreen empresaId={company.id} returnHref="/admin/empresas?pagina=2" />);
  await screen.findByRole("textbox", { name: "Empresa" });
  const back = screen.getByRole("link", { name: "Voltar para empresa" });
  const companyHref = `/admin/empresas/${company.id}?retorno=%2Fadmin%2Fempresas%3Fpagina%3D2`;
  expect(back.getAttribute("href")).toBe(companyHref);
  expect(screen.queryByText("Empresas / Administradores / Novo administrador")).toBeNull();
  await user.type(screen.getByRole("textbox", { name: "Nome completo" }), "Ana");
  await user.click(back);
  expect(screen.getByRole("dialog", { name: "Descartar cadastro?" })).toBeTruthy();
  expect(router.push).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Descartar rascunho" }));
  expect(router.push).toHaveBeenCalledWith(companyHref);
});

test("página de novo administrador valida, preserva dados no 409 e não solicita convite", async () => {
  const posts: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return posts.length === 1 ? new Response(null, { status: 409 })
        : json({ id: first.id, empresaId: company.id, estado: "PENDENTE_ATIVACAO" }, 201);
    }
    return json(company);
  }));
  const user = userEvent.setup();
  render(<AdministradorCreateScreen empresaId={company.id} returnHref="/admin/empresas?pagina=2" />);
  await screen.findByRole("textbox", { name: "Empresa" });
  await user.click(screen.getByRole("button", { name: "Cadastrar administrador" }));
  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Nome completo" }));
  expect(posts).toHaveLength(0);
  await user.type(screen.getByRole("textbox", { name: "Nome completo" }), "Ana");
  await user.type(screen.getByRole("textbox", { name: "E-mail" }), "ana@empresa.test");
  await user.click(screen.getByRole("button", { name: "Cadastrar administrador" }));
  expect(await screen.findByText("Este e-mail já está cadastrado. Corrija o endereço e tente novamente.")).toBeTruthy();
  expect((screen.getByRole("textbox", { name: "Nome completo" }) as HTMLInputElement).value).toBe("Ana");
  const email = screen.getByRole("textbox", { name: "E-mail" });
  await user.clear(email);
  await user.type(email, "outra@empresa.test");
  await user.click(screen.getByRole("button", { name: "Cadastrar administrador" }));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith(
    `/admin/empresas/${company.id}/administradores/${first.id}?retorno=%2Fadmin%2Fempresas%3Fpagina%3D2`,
  ));
  expect(posts).toEqual([{ nome: "Ana", email: "ana@empresa.test" }, { nome: "Ana", email: "outra@empresa.test" }]);
});

test("detalhe consulta convite real, solicita separadamente e só confirma pedido após 202", async () => {
  let invite = { estado: null as null | "SOLICITADO", podeSolicitar: true };
  let requests = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === `/api/super-admin/empresas/${company.id}`) return json(company);
    if (url === `/api/super-admin/administradores/${first.id}/convite` && init?.method === "POST") {
      requests++;
      invite = { estado: "SOLICITADO", podeSolicitar: false };
      return json({ estado: "SOLICITADO" }, 202);
    }
    if (url.endsWith(`/${first.id}/convite`)) return json(invite);
    if (url.endsWith(`/${first.id}`)) return json(first);
    throw Error(`Rota inesperada: ${url}`);
  }));
  const user = userEvent.setup();
  render(<AdministradorDetailScreen empresaId={company.id} usuarioId={first.id} returnHref="/admin/empresas" />, { wrapper: ToastProvider });
  expect(await screen.findByText("Convite ainda não solicitado")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Voltar para empresa" }).getAttribute("href"))
    .toBe(`/admin/empresas/${company.id}?retorno=%2Fadmin%2Fempresas`);
  expect(screen.queryByText(/Empresas \/ .* \/ Administrador/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Solicitar convite" }));
  expect(screen.getByRole("dialog", { name: "Solicitar convite de acesso?" })).toBeTruthy();
  expect(requests).toBe(0);
  await user.keyboard("{Escape}");
  expect(requests).toBe(0);
  await user.click(screen.getByRole("button", { name: "Solicitar convite" }));
  await user.click(screen.getByRole("button", { name: "Confirmar solicitação" }));
  expect(await screen.findByText("Solicitação registrada")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("O envio ainda não foi confirmado");
  expect(screen.getAllByRole("status")).toHaveLength(1);
  expect(screen.getByRole("status").closest('[aria-label="Notificações"]')).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Solicitar convite" })).toBeNull();
  expect(requests).toBe(1);
});

test("troca de administrador limpa dados anteriores antes da nova consulta", async () => {
  const pendingSecond = deferred<Response>();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === `/api/super-admin/empresas/${company.id}`) return json(company);
    if (url.endsWith(`/${second.id}`)) return pendingSecond.promise;
    if (url.endsWith(`/${first.id}/convite`) || url.endsWith(`/${second.id}/convite`))
      return json({ estado: null, podeSolicitar: true });
    if (url.endsWith(`/${first.id}`)) return json(first);
    throw Error(`Rota inesperada: ${url}`);
  }));
  const view = render(<AdministradorDetailScreen key={first.id} empresaId={company.id} usuarioId={first.id} returnHref="/admin/empresas" />);
  await screen.findByRole("heading", { name: first.nome });
  view.rerender(<AdministradorDetailScreen key={second.id} empresaId={company.id} usuarioId={second.id} returnHref="/admin/empresas" />);
  expect(screen.queryByRole("heading", { name: first.nome })).toBeNull();
  expect(screen.getByText("Carregando administrador…")).toBeTruthy();
  await act(async () => { pendingSecond.resolve(json(second)); });
  expect(await screen.findByRole("heading", { name: second.nome })).toBeTruthy();
});

test("bloqueio individual exige justificativa, reconsulta estado e não altera outros usuários", async () => {
  let state: "ATIVA" | "BLOQUEADA" = "ATIVA";
  const posts: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === `/api/super-admin/empresas/${company.id}`) return json(company);
    if (url.endsWith(`/${first.id}/convite`)) return json({ estado: "CONSUMIDO", podeSolicitar: false });
    if (url.endsWith(`/${first.id}`)) return json({ ...first, estado: state, habilitada: true });
    if (url.includes(`/usuarios/${first.id}/`) && init?.method === "POST") {
      posts.push(url);
      state = url.endsWith("/bloquear") ? "BLOQUEADA" : "ATIVA";
      return json({ id: first.id, estado: state, habilitada: true }, 201);
    }
    throw Error(`Rota inesperada: ${url}`);
  }));
  const user = userEvent.setup();
  render(<AdministradorDetailScreen empresaId={company.id} usuarioId={first.id} returnHref="/admin/empresas" />, { wrapper: ToastProvider });
  await screen.findByRole("button", { name: "Bloquear administrador" });
  await user.click(screen.getByRole("button", { name: "Bloquear administrador" }));
  expect((screen.getByRole("button", { name: "Confirmar bloqueio" }) as HTMLButtonElement).disabled).toBe(true);
  expect(posts).toHaveLength(0);
  await user.type(screen.getByRole("textbox", { name: "Justificativa obrigatória" }), "Revisão de acesso");
  await user.click(screen.getByRole("button", { name: "Confirmar bloqueio" }));
  expect(await screen.findByRole("button", { name: "Desbloquear administrador" })).toBeTruthy();
  expect(screen.getAllByText("Conta bloqueada. As sessões anteriores foram revogadas.")).toHaveLength(1);
  expect(screen.getByText("Conta bloqueada. As sessões anteriores foram revogadas.").closest('[aria-label="Notificações"]')).toBeTruthy();
  expect(screen.getByText("O acesso desta conta está bloqueado.").className).toContain("bg-danger-soft");
  expect(posts).toEqual([`/api/super-admin/usuarios/${first.id}/bloquear`]);
  await user.click(screen.getByRole("button", { name: "Desbloquear administrador" }));
  await user.type(screen.getByRole("textbox", { name: "Justificativa obrigatória" }), "Situação regularizada");
  await user.click(screen.getByRole("button", { name: "Confirmar desbloqueio" }));
  expect(await screen.findByRole("button", { name: "Bloquear administrador" })).toBeTruthy();
  expect(posts).toEqual([`/api/super-admin/usuarios/${first.id}/bloquear`,
    `/api/super-admin/usuarios/${first.id}/desbloquear`]);
});
