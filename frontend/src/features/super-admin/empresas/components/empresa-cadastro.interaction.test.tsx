import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { EmpresaCreateScreen } from "./empresa-create-screen";
import { EmpresaDetailScreen } from "./empresa-detail-screen";
import { EmpresasScreen } from "./empresas-screen";
import { DEFAULT_EMPRESAS_QUERY } from "../model/empresa-list-item";
import { ToastProvider } from "@/components/ui/toast";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const company = { id: "b03c6164-29dd-48e1-a0b2-9c3552ef23d9", razaoSocial: "Empresa Ltda", nomeFantasia: "Empresa", cnpj: "11222333000181", status: "ATIVA", createdAt: "2026-10-13T19:00:00.000Z", updatedAt: "2026-10-13T19:00:00.000Z" };
const created = { ...company, administrador: { id: "014675bc-d16f-4d2d-b6a7-687996784c26", empresaId: company.id, estado: "PENDENTE_ATIVACAO" } };

async function fillToReview(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole("textbox", { name: "Razão social" }), "Empresa Ltda");
  await user.type(screen.getByRole("textbox", { name: "Nome fantasia" }), "Empresa");
  await user.type(screen.getByRole("textbox", { name: "CNPJ" }), "11222333000181");
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  await user.type(screen.getByRole("textbox", { name: "Nome da filial" }), "Matriz");
  await user.type(screen.getByRole("textbox", { name: "Endereço" }), "Rua A, 10");
  await user.type(screen.getByRole("textbox", { name: "Contato" }), "contato@exemplo.test");
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  await user.type(screen.getByRole("textbox", { name: "Nome do administrador" }), "Administrador Exemplo");
  await user.type(screen.getByRole("textbox", { name: "E-mail do administrador" }), "admin@exemplo.test");
  await user.click(screen.getByRole("button", { name: "Continuar" }));
}

afterEach(() => { cleanup(); window.sessionStorage.clear(); vi.unstubAllGlobals(); router.push.mockReset(); router.replace.mockReset(); });

test("permite solicitar convite do primeiro administrador após confirmar cadastro, sem envio implícito", async () => {
  const requests = vi.fn(async (url: RequestInfo | URL) => String(url).endsWith('/convite')
    ? Response.json({ estado: 'SOLICITADO' }, { status: 202 }) : Response.json(created, { status: 201 }));
  vi.stubGlobal("fetch", requests);
  const user = userEvent.setup();
  render(<EmpresaCreateScreen />);
  await fillToReview(user);
  await user.click(screen.getByRole("button", { name: "Editar administrador" }));
  await user.click(screen.getByRole("checkbox", { name: "Solicitar envio do convite após cadastrar" }));
  await user.click(screen.getByRole("button", { name: /Revisão/ }));
  expect(requests).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Criar empresa" }));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/admin/empresas"));
  expect(requests).toHaveBeenCalledTimes(2);
  expect(String(requests.mock.calls[0][0])).toBe('/api/super-admin/empresas');
  expect(String(requests.mock.calls[1][0])).toBe(`/api/super-admin/administradores/${created.administrador.id}/convite`);
});

test("falha no convite mantém cadastro confirmado e leva ao administrador sem duplicar empresa", async () => {
  const requests = vi.fn(async (url: RequestInfo | URL) => String(url).endsWith('/convite')
    ? new Response(null, { status: 503 }) : Response.json(created, { status: 201 }));
  vi.stubGlobal("fetch", requests);
  const user = userEvent.setup();
  render(<EmpresaCreateScreen />);
  await fillToReview(user);
  await user.click(screen.getByRole("button", { name: "Editar administrador" }));
  await user.click(screen.getByRole("checkbox", { name: "Solicitar envio do convite após cadastrar" }));
  await user.click(screen.getByRole("button", { name: /Revisão/ }));
  await user.click(screen.getByRole("button", { name: "Criar empresa" }));
  expect((await screen.findByRole("alert")).textContent).toContain("foram criados");
  expect(screen.queryByRole("button", { name: "Criar empresa" })).toBeNull();
  expect(screen.getByRole("link", { name: "Consultar convite do administrador" }).getAttribute('href'))
    .toBe(`/admin/empresas/${created.id}/administradores/${created.administrador.id}`);
  expect(requests).toHaveBeenCalledTimes(2);
  expect(router.push).not.toHaveBeenCalled();
});

test("etapas validam, preservam dados, atualizam resumo e devolvem foco", async () => {
  const requests = vi.fn(async () => Response.json(created, { status: 201 }));
  vi.stubGlobal("fetch", requests);
  const user = userEvent.setup();
  render(<EmpresaCreateScreen />);
  expect((screen.getByRole("button", { name: /Revisão/ }) as HTMLButtonElement).disabled).toBe(true);
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  expect(screen.getByRole("textbox", { name: "Razão social" })).toBe(document.activeElement);
  await fillToReview(user);
  expect(requests).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Revisão" })).toBe(document.activeElement);
  expect(screen.getAllByText("Empresa Ltda").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Matriz").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Administrador Exemplo").length).toBeGreaterThan(0);
  await user.click(screen.getByRole("button", { name: "Editar primeira filial" }));
  expect(requests).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Primeira filial" })).toBe(document.activeElement);
  expect((screen.getByRole("textbox", { name: "Contato" }) as HTMLInputElement).value).toBe("contato@exemplo.test");
  await user.click(screen.getByRole("button", { name: /Revisão/ }));
  expect(screen.getByRole("heading", { name: "Revisão" })).toBeTruthy();
  expect(requests).not.toHaveBeenCalled();
});

test("POST ocorre somente na revisão; 409 mantém dados e permite nova tentativa", async () => {
  let creates = 0;
  let payload: Record<string, unknown> | undefined;
  vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    creates++;
    payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return creates === 1 ? new Response(null, { status: 409 }) : Response.json(created, { status: 201 });
  }));
  const user = userEvent.setup();
  render(<EmpresaCreateScreen returnHref="/admin/empresas?pagina=2" />);
  await fillToReview(user);
  expect(creates).toBe(0);
  await user.click(screen.getByRole("button", { name: "Criar empresa" }));
  expect((await screen.findByRole("alert")).textContent).toContain("CNPJ ou e-mail já cadastrado");
  await user.click(screen.getByRole("button", { name: "Editar administrador" }));
  expect(creates).toBe(1);
  const email = screen.getByRole("textbox", { name: "E-mail do administrador" }) as HTMLInputElement;
  expect(email.value).toBe("admin@exemplo.test");
  await user.clear(email);
  await user.type(email, "outro@exemplo.test");
  await user.click(screen.getByRole("button", { name: /Revisão/ }));
  expect(creates).toBe(1);
  await user.click(screen.getByRole("button", { name: "Criar empresa" }));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/admin/empresas?pagina=2"));
  expect(creates).toBe(2);
  expect(payload?.cnpj).toBe("11222333000181");
  expect((payload?.primeiraFilial as { cnpj: string }).cnpj).toBe("11222333000181");
});

test("envio pendente bloqueia submissão duplicada", async () => {
  let resolveCreate: ((response: Response) => void) | undefined;
  let creates = 0;
  let sentBody: Record<string, unknown> | undefined;
  vi.stubGlobal("fetch", vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
    creates++;
    sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Promise<Response>((resolve) => { resolveCreate = resolve; });
  }));
  const user = userEvent.setup();
  render(<EmpresaCreateScreen />);
  await fillToReview(user);
  const submit = screen.getByRole("button", { name: "Criar empresa" }) as HTMLButtonElement;
  fireEvent.click(submit);
  await waitFor(() => expect(creates).toBe(1));
  expect(submit.disabled).toBe(true);
  expect(router.push).not.toHaveBeenCalled();
  expect(window.sessionStorage.getItem("korus:empresa-criada")).toBeNull();
  expect(sentBody).toEqual({
    razaoSocial: "Empresa Ltda", nomeFantasia: "Empresa", cnpj: "11222333000181",
    primeiraFilial: { nome: "Matriz", cnpj: "11222333000181", endereco: "Rua A, 10", contato: "contato@exemplo.test" },
    administrador: { nome: "Administrador Exemplo", email: "admin@exemplo.test" },
  });
  fireEvent.submit(submit.closest("form")!);
  expect(creates).toBe(1);
  await act(async () => { resolveCreate!(Response.json(created, { status: 201 })); });
  expect(router.push).toHaveBeenCalledWith("/admin/empresas");
});

test("Enter e submit implícito nas etapas 1 a 3 não cadastram; revisão exige confirmação", async () => {
  const requests = vi.fn(async () => Response.json(created, { status: 201 }));
  vi.stubGlobal("fetch", requests);
  const user = userEvent.setup();
  render(<EmpresaCreateScreen />);
  const form = screen.getByRole("textbox", { name: "Razão social" }).closest("form")!;
  await user.type(screen.getByRole("textbox", { name: "Razão social" }), "Empresa Ltda{enter}");
  fireEvent.submit(form);
  expect(screen.getByRole("heading", { name: "Empresa" })).toBeTruthy();
  expect(requests).not.toHaveBeenCalled();
  await user.type(screen.getByRole("textbox", { name: "Nome fantasia" }), "Empresa");
  await user.type(screen.getByRole("textbox", { name: "CNPJ" }), "11222333000181");
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  await user.type(screen.getByRole("textbox", { name: "Nome da filial" }), "Matriz");
  await user.type(screen.getByRole("textbox", { name: "Endereço" }), "Rua A, 10");
  await user.type(screen.getByRole("textbox", { name: "Contato" }), "contato@exemplo.test{enter}");
  fireEvent.submit(form);
  expect(screen.getByRole("heading", { name: "Primeira filial" })).toBeTruthy();
  expect(requests).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  await user.type(screen.getByRole("textbox", { name: "Nome do administrador" }), "Administrador Exemplo");
  await user.type(screen.getByRole("textbox", { name: "E-mail do administrador" }), "admin@exemplo.test{enter}");
  fireEvent.submit(form);
  expect(screen.getByRole("heading", { name: "Administrador" })).toBeTruthy();
  expect(requests).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  expect(screen.getByRole("heading", { name: "Revisão" })).toBeTruthy();
  fireEvent.submit(form);
  expect(requests).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Criar empresa" }));
  await waitFor(() => expect(requests).toHaveBeenCalledTimes(1));
});

test("CNPJ próprio da filial exige raiz igual e dígitos válidos", async () => {
  const user = userEvent.setup();
  render(<EmpresaCreateScreen />);
  await user.type(screen.getByRole("textbox", { name: "Razão social" }), "Empresa Ltda");
  await user.type(screen.getByRole("textbox", { name: "Nome fantasia" }), "Empresa");
  await user.type(screen.getByRole("textbox", { name: "CNPJ" }), "11222333000181");
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  await user.click(screen.getByRole("radio", { name: "Informar CNPJ próprio" }));
  await user.type(screen.getByRole("textbox", { name: "Nome da filial" }), "Filial B");
  const branchCnpj = screen.getByRole("textbox", { name: "CNPJ próprio da filial" });
  await user.clear(branchCnpj);
  await user.type(branchCnpj, "11222333000263");
  await user.type(screen.getByRole("textbox", { name: "Endereço" }), "Rua B, 20");
  await user.type(screen.getByRole("textbox", { name: "Contato" }), "1133334444");
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  expect(screen.getByRole("textbox", { name: "CNPJ próprio da filial" })).toBe(document.activeElement);
  expect(screen.getByText("Informe um CNPJ válido.")).toBeTruthy();
  await user.clear(branchCnpj);
  await user.type(branchCnpj, "11222333000262");
  await user.click(screen.getByRole("radio", { name: "Utilizar o mesmo CNPJ da empresa" }));
  await user.click(screen.getByRole("radio", { name: "Informar CNPJ próprio" }));
  expect((screen.getByRole("textbox", { name: "CNPJ próprio da filial" }) as HTMLInputElement).value).toBe("11.222.333/0002-62");
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  expect(screen.getByRole("heading", { name: "Administrador" })).toBeTruthy();
});

test("cancelar cadastro preenchido exige confirmação e preserva o rascunho ao continuar", async () => {
  const user = userEvent.setup();
  render(<EmpresaCreateScreen returnHref="/admin/empresas?pagina=2" />);
  const back = screen.getByRole("link", { name: "Voltar para empresas" });
  expect(back.getAttribute("href")).toBe("/admin/empresas?pagina=2");
  expect(screen.queryByText("Empresas / Nova empresa")).toBeNull();
  await user.type(screen.getByRole("textbox", { name: "Razão social" }), "Empresa Ltda");
  await user.click(back);
  expect(router.push).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog", { name: "Descartar cadastro?" })).toBeTruthy();
  await user.keyboard("{Escape}");
  expect((screen.getByRole("textbox", { name: "Razão social" }) as HTMLInputElement).value).toBe("Empresa Ltda");
  await user.click(screen.getByRole("button", { name: "Cancelar" }));
  await user.click(screen.getByRole("button", { name: "Descartar rascunho" }));
  expect(router.push).toHaveBeenCalledWith("/admin/empresas?pagina=2");
});

test("cancelar edição alterada exige confirmação e não envia PATCH", async () => {
  const requests: RequestInit[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(init ?? {});
    return Response.json(company);
  }));
  const user = userEvent.setup();
  render(<EmpresaDetailScreen id={company.id} editing />);
  const fantasy = await screen.findByRole("textbox", { name: "Nome fantasia" });
  expect((screen.getByRole("button", { name: "Salvar alterações" }) as HTMLButtonElement).disabled).toBe(true);
  await user.clear(fantasy);
  await user.type(fantasy, "Novo nome");
  const back = screen.getByRole("link", { name: "Voltar para empresa" });
  expect(back.getAttribute("href")).toBe(`/admin/empresas/${company.id}?retorno=%2Fadmin%2Fempresas`);
  await user.click(back);
  expect(screen.getByRole("dialog", { name: "Descartar alterações?" })).toBeTruthy();
  expect(router.push).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Continuar editando" }));
  expect((fantasy as HTMLInputElement).value).toBe("Novo nome");
  await user.click(screen.getByRole("button", { name: "Cancelar" }));
  await user.click(screen.getByRole("button", { name: "Descartar alterações" }));
  expect(router.push).toHaveBeenCalledWith(`/admin/empresas/${company.id}?retorno=%2Fadmin%2Fempresas`);
  expect(requests.some((request) => request.method === "PATCH")).toBe(false);
});

test("listagem reconsulta a API após cadastro confirmado e mostra resultado real", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const requests: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    requests.push(String(input));
    return Response.json({ itens: [company], total: 1, pagina: 1, limite: 20 });
  }));
  render(<EmpresasScreen initialQuery={DEFAULT_EMPRESAS_QUERY} />);
  const list = within(await screen.findByRole("list", { name: "Lista administrativa de empresas" }));
  expect(list.getByText("Empresa Ltda")).toBeTruthy();
  expect(list.getByRole("link", { name: "Ver detalhes de Empresa" }).getAttribute("href")).toBe(`/admin/empresas/${company.id}?retorno=${encodeURIComponent("/admin/empresas?pagina=1&limite=20")}`);
  expect(screen.queryByRole("table")).toBeNull();
  expect(requests).toEqual(["/api/super-admin/empresas?pagina=1&limite=20"]);
  expect(screen.queryByText(/primeiro administrador cadastrados com sucesso/)).toBeNull();
  expect(window.sessionStorage.getItem("korus:empresa-criada")).toBeNull();
});

test("edição envia PATCH parcial e detalhe não inventa filiais", async () => {
  const requests: RequestInit[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(init ?? {});
    return Response.json(init?.method === "PATCH" ? { ...company, nomeFantasia: "Novo nome" } : company);
  }));
  const user = userEvent.setup();
  const view = render(<EmpresaDetailScreen id={company.id} editing />, { wrapper: ToastProvider });
  const fantasy = await screen.findByRole("textbox", { name: "Nome fantasia" });
  await user.clear(fantasy);
  await user.type(fantasy, "Novo nome");
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
  await waitFor(() => expect(requests.some((request) => request.method === "PATCH")).toBe(true));
  expect(JSON.parse(String(requests.find((request) => request.method === "PATCH")?.body))).toEqual({ nomeFantasia: "Novo nome" });
  view.rerender(<EmpresaDetailScreen id={company.id} />);
  await user.tab();
  expect((await screen.findAllByText("13/10/2026")).length).toBeGreaterThan(0);
  expect(screen.queryByText(/filiais ativas/i)).toBeNull();
  expect(screen.getByRole("status").closest('[aria-label="Notificações"]')).toBeTruthy();
  expect(screen.queryByText("Cadastro da empresa atualizado com sucesso.")).toBeNull();
});

test("bloqueio no detalhe exige justificativa e atualiza status após HTTP 201", async () => {
  let changes = 0;
  vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") { changes++; return Response.json({ ...company, status: "BLOQUEADA" }, { status: 201 }); }
    return Response.json(company);
  }));
  const user = userEvent.setup();
  render(<EmpresaDetailScreen id={company.id} />, { wrapper: ToastProvider });
  await screen.findByRole("button", { name: "Bloquear empresa" });
  expect(screen.getByRole("link", { name: "Voltar para empresas" }).getAttribute("href")).toBe("/admin/empresas");
  expect(screen.queryByText(/Empresas \/ Empresa/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Bloquear empresa" }));
  const confirm = screen.getByRole("button", { name: "Confirmar bloqueio" }) as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);
  expect(changes).toBe(0);
  await user.type(screen.getByRole("textbox", { name: "Justificativa obrigatória" }), "Solicitação administrativa");
  await user.click(confirm);
  expect((await screen.findByRole("status")).textContent).toContain("bloqueada com sucesso");
  expect(screen.getAllByRole("status")).toHaveLength(1);
  expect(screen.getByRole("status").closest('[aria-label="Notificações"]')).toBeTruthy();
  expect(changes).toBe(1);
  expect(screen.getByRole("button", { name: "Desbloquear empresa" })).toBeTruthy();
});

test("bloqueio pela lista confirma o sucesso somente no toast e atualiza o status", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let bloqueada = false;
  vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      bloqueada = true;
      return Response.json({ ...company, status: "BLOQUEADA" }, { status: 201 });
    }
    return Response.json({ itens: [{ ...company, status: bloqueada ? "BLOQUEADA" : "ATIVA" }], total: 1, pagina: 1, limite: 20 });
  }));
  const user = userEvent.setup();
  render(<EmpresasScreen initialQuery={DEFAULT_EMPRESAS_QUERY} />, { wrapper: ToastProvider });
  const list = within(await screen.findByRole("list", { name: "Lista administrativa de empresas" }));
  await user.click(list.getByRole("button", { name: "Ações da empresa Empresa" }));
  await user.click(screen.getByRole("menuitem", { name: "Bloquear empresa" }));
  await user.type(screen.getByLabelText("Justificativa obrigatória"), "Solicitação administrativa");
  await user.click(screen.getByRole("button", { name: "Confirmar bloqueio" }));
  const message = "Empresa Empresa bloqueada com sucesso.";
  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.getAllByText(message)).toHaveLength(1);
  expect(screen.getByText(message).closest('[aria-label="Notificações"]')).toBeTruthy();
  await waitFor(() => expect(within(screen.getByRole("list", { name: "Lista administrativa de empresas" })).getByText("Bloqueada")).toBeTruthy());
});
