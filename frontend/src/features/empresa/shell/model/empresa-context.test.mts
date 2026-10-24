import assert from "node:assert/strict";
import test from "node:test";
import {
  criarContextoEmpresa,
  iniciaisDoPerfil,
  rotuloDoContextoFilial,
  rotuloDoPerfil,
} from "./empresa-context.ts";
import type { IdentidadeAutenticada } from "../../../session/model/session.ts";

const administrador: IdentidadeAutenticada = {
  usuarioId: "usuario-admin",
  perfil: "ADMINISTRADOR",
  empresaId: "empresa-1",
  filialId: null,
};

const operacional: IdentidadeAutenticada = {
  usuarioId: "usuario-operacional",
  perfil: "OPERACIONAL",
  empresaId: "empresa-1",
  filialId: "filial-1",
};

test("preserva empresa e representa filial não selecionada do administrador", () => {
  const contexto = criarContextoEmpresa(administrador);

  assert.equal(contexto.empresaId, "empresa-1");
  assert.equal(contexto.usuarioId, "usuario-admin");
  assert.equal(contexto.perfil, "ADMINISTRADOR");
  assert.deepEqual(contexto.filial, {
    status: "nao-selecionada",
    filialId: null,
  });
  assert.equal(rotuloDoContextoFilial(contexto.filial), "Filial não selecionada");
  assert.equal(rotuloDoPerfil(contexto.perfil), "Administrador");
  assert.equal(iniciaisDoPerfil(contexto.perfil), "AD");
});

test("preserva a filial vinculada e identifica o perfil operacional", () => {
  const contexto = criarContextoEmpresa(operacional);

  assert.equal(contexto.empresaId, "empresa-1");
  assert.deepEqual(contexto.filial, {
    status: "selecionada",
    filialId: "filial-1",
  });
  assert.equal(rotuloDoContextoFilial(contexto.filial), "Filial vinculada");
  assert.equal(rotuloDoPerfil(contexto.perfil), "Operacional");
  assert.equal(iniciaisDoPerfil(contexto.perfil), "OP");
});

test("rejeita identidade do Super Admin no contexto empresarial", () => {
  assert.throws(
    () => criarContextoEmpresa({
      usuarioId: "super-1",
      perfil: "SUPER_ADMIN",
      empresaId: null,
      filialId: null,
    }),
    /não pertence ao ambiente da empresa/,
  );
});

test("apresentação usa nome fantasia e acompanha a filial autorizada selecionada na navbar", () => {
  const identity = { ...administrador, empresaNomeFantasia: "Celulares Centro", filiaisAtivas: [
    { id: "filial-a", nome: "Centro" }, { id: "filial-b", nome: "Norte" },
  ] };
  assert.equal(criarContextoEmpresa(identity, "filial-a").empresaNomeFantasia, "Celulares Centro");
  assert.deepEqual(criarContextoEmpresa(identity, "filial-b").filial, { status: "selecionada", filialId: "filial-b", nome: "Norte" });
  assert.deepEqual(criarContextoEmpresa(identity, "").filial, { status: "nao-selecionada", filialId: null });
  assert.deepEqual(criarContextoEmpresa(identity, "filial-alheia").filial, { status: "nao-selecionada", filialId: null });
  assert.equal(criarContextoEmpresa({ ...operacional, filiaisAtivas: [{ id: "filial-1", nome: "Vinculada" }] }, "filial-b").filial.filialId, "filial-1");
});
