import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OsAnexos } from "./os-anexos";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([false, true])(
  "OS encerrada restringe upload e exclusão conforme administrador=%s e PDF só baixa",
  async (administrador) => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json([
            {
              id: "pdf",
              etapa: "ENTREGA",
              mime: "application/pdf",
              tamanho: 20,
              estado: "ATIVO",
              criadoEm: "2026-12-03T12:00:00Z",
            },
          ]),
        ),
    );
    render(
      <OsAnexos
        filialId="f"
        osId="os"
        encerrada
        administrador={administrador}
      />,
    );
    await screen.findByRole("link", { name: "Baixar" });
    expect(
      screen.queryByRole("link", { name: "Visualizar em nova aba" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Enviar anexo" })).toBeNull();
    const menu = screen.queryByRole("button", { name: /Mais ações para anexo 1/ });
    if (administrador) {
      expect(menu).toBeTruthy();
      await userEvent.click(menu!);
      expect(screen.getByRole("menuitem", { name: "Excluir" })).toBeTruthy();
      expect(screen.queryByRole("menuitem", { name: "Visualizar em nova aba" })).toBeNull();
    } else {
      expect(menu).toBeNull();
    }
  },
);

it("libera nova chave após 503 seguido de 410, preservando o arquivo e a etapa", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({}, { status: 410 }))
    .mockResolvedValueOnce(
      Response.json(
        { estado: "ATIVO", compressaoComPerdas: true },
        { status: 201 },
      ),
    )
    .mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal("fetch", fetcher);
  render(<OsAnexos filialId="f" osId="os" />);
  await screen.findByText("Nenhum anexo nesta OS.");
  const user = userEvent.setup();
  await user.upload(
    screen.getByLabelText("Arquivo de até 10 MB"),
    new File(["teste"], "imagem.jpg", { type: "image/jpeg" }),
  );
  const button = screen.getByRole("button", { name: "Enviar anexo" });
  await user.click(button);
  await screen.findByText(
    "Não foi possível acessar o armazenamento de arquivos. Tente novamente em instantes.",
  );
  await user.click(button);
  await screen.findByText(
    "O envio anterior foi encerrado. Você pode iniciar um novo envio.",
  );
  await user.click(button);
  await screen.findByText(
    "Anexo adicionado com compressão JPEG com perdas (qualidade 92).",
  );
  expect(fetcher.mock.calls[1][1].body.get("chaveIdempotencia")).toBe(
    fetcher.mock.calls[2][1].body.get("chaveIdempotencia"),
  );
  expect(fetcher.mock.calls[3][1].body.get("chaveIdempotencia")).not.toBe(
    fetcher.mock.calls[2][1].body.get("chaveIdempotencia"),
  );
});
it("apresenta limite, agrupamento e confirmação obrigatória da exclusão", async () => {
  const itens = Array.from({ length: 15 }, (_, i) => ({
    id: "anexo-" + i,
    etapa: "ENTREGA",
    mime: "image/png",
    tamanho: 42,
    estado: "ATIVO",
    criadoEm: "2026-12-03T12:00:00Z",
  }));
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json(itens))
    .mockResolvedValueOnce(
      Response.json({ estado: "PENDENTE_EXCLUSAO" }, { status: 202 }),
    )
    .mockResolvedValueOnce(
      Response.json([{ ...itens[0], estado: "PENDENTE_EXCLUSAO" }]),
    );
  vi.stubGlobal("fetch", fetcher);
  render(<OsAnexos filialId="filial" osId="os" />);
  expect(await screen.findByText("15 de 15 anexos ativos")).toBeTruthy();
  expect(
    screen
      .getByRole("button", { name: "Enviar anexo" })
      .hasAttribute("disabled"),
  ).toBe(true);
  const user = userEvent.setup();
  const visualizar = screen.getAllByRole("link", { name: "Visualizar em nova aba" })[0];
  expect(visualizar.getAttribute("target")).toBe("_blank");
  await user.click(screen.getByRole("button", { name: /Mais ações para anexo 1 de/ }));
  expect(screen.getByRole("menuitem", { name: "Baixar" }).getAttribute("href")).toContain("/anexo-0/download");
  await user.click(screen.getByRole("menuitem", { name: "Excluir" }));
  const confirmar = screen.getByRole("button", { name: "Confirmar exclusão" });
  expect(confirmar.hasAttribute("disabled")).toBe(true);
  await user.type(screen.getByLabelText("Justificativa"), "Duplicado");
  await user.click(confirmar);
  expect(await screen.findByText("Exclusão pendente")).toBeTruthy();
  expect(fetcher.mock.calls[1][1].body).toBe(
    JSON.stringify({ justificativa: "Duplicado" }),
  );
});

it("preserva o arquivo, a etapa e a chave ao repetir um envio de resultado incerto", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ estado: "ATIVO" }, { status: 201 }))
    .mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal("fetch", fetcher);
  render(<OsAnexos filialId="filial" osId="os" />);
  await screen.findByText("Nenhum anexo nesta OS.");
  const user = userEvent.setup();
  const arquivo = new File(["teste"], "evidencia.pdf", {
    type: "application/pdf",
  });
  await user.selectOptions(screen.getByRole("combobox"), "DIAGNOSTICO");
  await user.upload(screen.getByLabelText("Arquivo de até 10 MB"), arquivo);
  const enviar = screen.getByRole("button", { name: "Enviar anexo" });
  await user.click(enviar);
  expect(await screen.findByRole("alert")).toBeTruthy();
  await user.click(enviar);
  expect(await screen.findByText("Anexo adicionado.")).toBeTruthy();
  const original = fetcher.mock.calls[1][1].body,
    repeticao = fetcher.mock.calls[2][1].body;
  expect(repeticao.get("chaveIdempotencia")).toBe(
    original.get("chaveIdempotencia"),
  );
  expect(repeticao.get("etapa")).toBe("DIAGNOSTICO");
  expect(repeticao.get("arquivo").name).toBe("evidencia.pdf");
});
