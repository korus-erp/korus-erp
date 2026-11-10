import { expect, test, vi } from "vitest";
import {
  listarOperacionais,
  consultarOperacional,
  salvarOperacional,
  transferirOperacional,
  solicitarConviteOperacional,
} from "./operacionais-http";

const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";
const usuario = {
  id: "33333333-3333-4333-8333-333333333333",
  empresaId,
  filialId,
  nome: "Ana",
  email: "ana@example.com",
  estado: "ATIVA" as const,
  habilitada: true,
};

test("lista pela API da filial com filtros e paginação aplicados pelo servidor", async () => {
  const request = vi.fn<typeof fetch>(async () =>
    Response.json({
      itens: [usuario],
      total: 21,
      pagina: 2,
      limite: 20,
    }),
  );
  const result = await listarOperacionais(
    empresaId,
    filialId,
    {
      busca: "Ana",
      estado: "ATIVA",
      pagina: 2,
      limite: 20,
    },
    undefined,
    request,
  );
  expect(result.total).toBe(21);
  expect(String(request.mock.calls[0][0])).toBe(
    `/api/empresa/empresas/${empresaId}/filiais/${filialId}/usuarios?pagina=2&limite=20&busca=Ana&estado=ATIVA`,
  );
  expect(request.mock.calls[0][1]).toMatchObject({
    credentials: "same-origin",
    cache: "no-store",
  });
});

test.each([
  { ...usuario, empresaId: "44444444-4444-4444-8444-444444444444" },
  { ...usuario, filialId: "44444444-4444-4444-8444-444444444444" },
  { ...usuario, estado: "INVENTADA" },
])(
  "não aceita respostas de outro escopo ou situação desconhecida",
  async (item) => {
    await expect(
      listarOperacionais(
        empresaId,
        filialId,
        { busca: "", estado: "", pagina: 1, limite: 20 },
        undefined,
        async () =>
          Response.json({ itens: [item], total: 1, pagina: 1, limite: 20 }),
      ),
    ).rejects.toMatchObject({ kind: "unavailable" });
  },
);
test("consulta, edição e transferência validam a identidade e o destino retornados", async () => {
  const destinoId = "44444444-4444-4444-8444-444444444444";
  expect(
    await consultarOperacional(
      empresaId,
      filialId,
      usuario.id,
      undefined,
      async () => Response.json(usuario),
    ),
  ).toEqual(usuario);
  const edited = await salvarOperacional(
    empresaId,
    filialId,
    usuario.id,
    { nome: "Ana", email: "ana@example.com" },
    async () => Response.json(usuario),
  );
  expect(edited.id).toBe(usuario.id);
  await expect(
    transferirOperacional(empresaId, filialId, usuario, destinoId, async () =>
      Response.json(usuario),
    ),
  ).rejects.toMatchObject({ kind: "unavailable" });
  expect(
    (
      await transferirOperacional(
        empresaId,
        filialId,
        usuario,
        destinoId,
        async () => Response.json({ ...usuario, filialId: destinoId }),
      )
    ).filialId,
  ).toBe(destinoId);
});
test("solicitação de convite exige 202 com estado SOLICITADO e não afirma envio", async () => {
  await solicitarConviteOperacional(empresaId, filialId, usuario.id, async () =>
    Response.json({ estado: "SOLICITADO" }, { status: 202 }),
  );
  await expect(
    solicitarConviteOperacional(empresaId, filialId, usuario.id, async () =>
      Response.json({ estado: "ENVIADO" }, { status: 202 }),
    ),
  ).rejects.toMatchObject({ kind: "unavailable" });
});
