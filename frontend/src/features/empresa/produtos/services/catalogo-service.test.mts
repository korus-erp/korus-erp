import assert from "node:assert/strict";
import test from "node:test";
import { listarCategorias } from "./catalogo-service.ts";

const empresaId = "11111111-1111-4111-8111-111111111111";
const filialId = "22222222-2222-4222-8222-222222222222";
const timestamp = "2026-10-23T20:00:00.000Z";

test("pagina todas as categorias reais antes de montar o filtro", async () => {
  const calls: string[] = [];
  const request: typeof fetch = async (input) => {
    calls.push(String(input));
    const pagina = calls.length;
    return Response.json({
      itens: [{
        id: `${pagina}1111111-1111-4111-8111-111111111111`,
        empresaId,
        nome: `Categoria ${pagina}`,
        createdAt: timestamp,
        updatedAt: timestamp,
      }],
      total: 2,
      pagina,
      limite: 100,
    });
  };
  const categorias = await listarCategorias(empresaId, filialId, undefined, request);
  assert.equal(categorias.length, 2);
  assert.deepEqual(calls, [
    `/api/empresa/empresas/${empresaId}/filiais/${filialId}/categorias?pagina=1&limite=100`,
    `/api/empresa/empresas/${empresaId}/filiais/${filialId}/categorias?pagina=2&limite=100`,
  ]);
});
