import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { DEFAULT_EMPRESAS_QUERY, type EmpresasQuery } from "../model/empresa-list-item";
import { EmpresasScreen } from "./empresas-screen";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const company = {
  id: "b03c6164-29dd-48e1-a0b2-9c3552ef23d9", razaoSocial: "Empresa antiga Ltda", nomeFantasia: "Empresa antiga",
  cnpj: "11222333000181", status: "ATIVA", createdAt: "2026-10-13T19:00:00.000Z", updatedAt: "2026-10-13T19:00:00.000Z",
};
const created = {
  ...company, id: "d817b67c-7d9e-4c11-9c2f-128d6a5e4c91", razaoSocial: "Empresa nova Ltda", nomeFantasia: "Empresa nova",
  administrador: { id: "014675bc-d16f-4d2d-b6a7-687996784c26", empresaId: "d817b67c-7d9e-4c11-9c2f-128d6a5e4c91", estado: "PENDENTE_ATIVACAO" },
};

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status });
}

function page(query: EmpresasQuery, items = [company], total = items.length) {
  return { itens: items, total, pagina: query.pagina, limite: query.limite };
}

async function openForm(query: EmpresasQuery = DEFAULT_EMPRESAS_QUERY) {
  const user = userEvent.setup();
  render(<EmpresasScreen initialQuery={query} />);
  await user.click(screen.getByRole("button", { name: "Nova empresa" }));
  return user;
}

async function fillForm(user: ReturnType<typeof userEvent.setup>, administratorName = "Administrador Exemplo") {
  const enterprise = within(screen.getByRole("region", { name: "Dados da empresa" }));
  const branch = within(screen.getByRole("region", { name: "Dados da primeira filial" }));
  const administrator = within(screen.getByRole("region", { name: "Primeiro administrador" }));
  await user.type(enterprise.getByRole("textbox", { name: "Razão social" }), "Empresa nova Ltda");
  await user.type(enterprise.getByRole("textbox", { name: "Nome fantasia" }), "Empresa nova");
  await user.type(enterprise.getByRole("textbox", { name: "CNPJ" }), "11222333000181");
  await user.type(branch.getByRole("textbox", { name: "Nome da filial" }), "Matriz");
  await user.type(branch.getByRole("textbox", { name: "CNPJ" }), "11222333000181");
  await user.type(branch.getByRole("textbox", { name: "Endereço" }), "Rua A, 10");
  await user.type(branch.getByRole("textbox", { name: "Contato" }), "contato@exemplo.test");
  await user.type(administrator.getByRole("textbox", { name: "Nome do administrador" }), administratorName);
  await user.type(administrator.getByRole("textbox", { name: "E-mail do administrador" }), "Admin@exemplo.test");
  return { enterprise, branch, administrator };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("409 mantém os nove campos e permite corrigir o e-mail e reenviar", async () => {
  let creates = 0;
  vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") return ++creates === 1 ? new Response(null, { status: 409 }) : json(created, 201);
    return json(page(DEFAULT_EMPRESAS_QUERY));
  }));
  const user = await openForm();
  const fields = await fillForm(user);
  await user.click(screen.getByRole("button", { name: "Cadastrar empresa" }));
  expect((await screen.findByRole("alert")).textContent).toContain("CNPJ ou e-mail já cadastrado");
  for (const [scope, label, value] of [
    [fields.enterprise, "Razão social", "Empresa nova Ltda"],
    [fields.enterprise, "Nome fantasia", "Empresa nova"],
    [fields.enterprise, "CNPJ", "11222333000181"],
    [fields.branch, "Nome da filial", "Matriz"],
    [fields.branch, "CNPJ", "11222333000181"],
    [fields.branch, "Endereço", "Rua A, 10"],
    [fields.branch, "Contato", "contato@exemplo.test"],
    [fields.administrator, "Nome do administrador", "Administrador Exemplo"],
    [fields.administrator, "E-mail do administrador", "Admin@exemplo.test"],
  ] as const) {
    expect((scope.getByRole("textbox", { name: label }) as HTMLInputElement).value).toBe(value);
  }
  const email = fields.administrator.getByRole("textbox", { name: "E-mail do administrador" }) as HTMLInputElement;
  expect(email.value).toBe("Admin@exemplo.test");
  await user.clear(email);
  await user.type(email, "Novo@exemplo.test");
  await user.click(screen.getByRole("button", { name: "Cadastrar empresa" }));
  await waitFor(() => expect(creates).toBe(2));
  expect((await screen.findByRole("status")).textContent).toContain("primeiro administrador cadastrados com sucesso");
});

test("submissão pendente bloqueia novo envio e libera a tela após 201", async () => {
  let resolveCreate: ((response: Response) => void) | undefined;
  let creates = 0;
  vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      creates++;
      return new Promise<Response>((resolve) => { resolveCreate = resolve; });
    }
    return json(page(DEFAULT_EMPRESAS_QUERY));
  }));
  const user = await openForm();
  await fillForm(user);
  const submit = screen.getByRole("button", { name: "Cadastrar empresa" }) as HTMLButtonElement;
  fireEvent.click(submit);
  await waitFor(() => expect(creates).toBe(1));
  expect(submit.disabled).toBe(true);
  const form = submit.closest("form")!;
  expect(form.getAttribute("aria-busy")).toBe("true");
  fireEvent.submit(form);
  expect(creates).toBe(1);
  await act(async () => { resolveCreate!(json(created, 201)); });
  expect((await screen.findByRole("status")).textContent).toContain("primeiro administrador cadastrados com sucesso");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(creates).toBe(1);
});

test("201 reconsulta a página com filtros preservados e aceita nome de 200 caracteres após trim", async () => {
  const query: EmpresasQuery = { busca: "Empresa", cnpj: "", status: "ATIVA", pagina: 2, limite: 20 };
  const lists: string[] = [];
  let creates = 0;
  let postBody: Record<string, unknown> | undefined;
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      creates++;
      postBody = JSON.parse(String(init.body)) as Record<string, unknown>;
      return json(created, 201);
    }
    lists.push(String(input));
    return json(page(query, lists.length === 1 ? [company] : [created], 42));
  }));
  const user = await openForm(query);
  await screen.findByText("Empresa antiga");
  const longName = ` ${"A".repeat(200)} `;
  const { administrator } = await fillForm(user, longName);
  expect((administrator.getByRole("textbox", { name: "Nome do administrador" }) as HTMLInputElement).value).toBe(longName);
  await user.click(screen.getByRole("button", { name: "Cadastrar empresa" }));
  await screen.findByText("Empresa nova");
  expect(creates).toBe(1);
  expect((screen.getByRole("status").textContent ?? "")).toContain("A conta do administrador está pendente de ativação; nenhum convite foi enviado.");
  expect(lists).toHaveLength(2);
  expect(lists[1]).toBe(lists[0]);
  expect(lists[1]).toContain("busca=Empresa");
  expect(lists[1]).toContain("status=ATIVA");
  expect(lists[1]).toContain("pagina=2");
  expect((screen.getByRole("searchbox", { name: "Empresa" }) as HTMLInputElement).value).toBe("Empresa");
  expect((screen.getByRole("combobox", { name: "Status" }) as HTMLSelectElement).value).toBe("ATIVA");
  expect(screen.getByText(/Página 2 de 3/)).toBeTruthy();
  expect((postBody?.administrador as { nome: string }).nome).toBe("A".repeat(200));
});

test("nome com mais de 200 caracteres após trim não envia e recebe foco", async () => {
  let creates = 0;
  vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") creates++;
    return json(page(DEFAULT_EMPRESAS_QUERY));
  }));
  const user = await openForm();
  const { administrator } = await fillForm(user, "A".repeat(201));
  await user.click(screen.getByRole("button", { name: "Cadastrar empresa" }));
  const name = administrator.getByRole("textbox", { name: "Nome do administrador" });
  expect(name).toBe(document.activeElement);
  expect(administrator.getByText("Informe um nome de até 200 caracteres.")).toBeTruthy();
  expect(creates).toBe(0);
});
