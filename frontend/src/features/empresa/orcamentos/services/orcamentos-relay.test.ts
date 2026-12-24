import { expect, test, vi } from "vitest";
import { relayOrcamentos } from "./orcamentos-relay";
const base = "http://localhost:3000";
const params = {
  empresaId: crypto.randomUUID(),
  filialId: crypto.randomUUID(),
};
const request = (origin = base) =>
  new Request(base + "/api/empresa", {
    method: "POST",
    headers: {
      origin,
      cookie: "korus_session=" + "a".repeat(43),
      "content-type": "application/json",
    },
    body: "{}",
  });
test("rejeita origem externa e caminhos fora do contrato antes de enviar a sessão", async () => {
  const enviar = vi.fn();
  expect(
    (
      await relayOrcamentos(
        request("http://localhost:4000"),
        base,
        params,
        enviar,
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await relayOrcamentos(
        request(),
        base,
        { ...params, recurso: ["pdf"] },
        enviar,
      )
    ).status,
  ).toBe(404);
  expect(enviar).not.toHaveBeenCalled();
});
test("protege a seleção do catálogo e preserva MODULE_DISABLED sem cache", async () => {
  const enviar = vi.fn(async () =>
    Response.json(
      {
        statusCode: 403,
        code: "MODULE_DISABLED",
        message: "Módulo indisponível.",
        requestId: "r1",
      },
      { status: 403 },
    ),
  );
  const resposta = await relayOrcamentos(
    request(),
    base,
    { ...params, recurso: ["produtos"] },
    enviar,
  );
  expect(resposta.status).toBe(403);
  expect(resposta.headers.get("cache-control")).toContain("no-store");
  expect((await resposta.json()).code).toBe("MODULE_DISABLED");
  expect(enviar).toHaveBeenCalledWith(
    new URL(
      base +
        "/empresas/" +
        params.empresaId +
        "/filiais/" +
        params.filialId +
        "/orcamentos/produtos",
    ),
    expect.objectContaining({ method: "POST", cache: "no-store" }),
  );
});

test("repassa as escolhas por produto em PATCH e preserva o conflito sem cache", async () => {
  const id = crypto.randomUUID();
  const payload = {
    chaveIdempotencia: crypto.randomUUID(),
    versaoEsperada: 2,
    justificativaPreco: "Condição negociada",
    itens: [{ produtoId: crypto.randomUUID(), quantidade: 1, referencia: "a".repeat(64), escolhaPreco: "ANTERIOR" }],
  };
  const montar = (origin: string) => new Request(base + "/api/empresa", {
    method: "PATCH",
    headers: { origin, cookie: "korus_session=" + "a".repeat(43), "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const erro = { statusCode: 409, code: "CONFLICT", message: "A operação conflita com o estado atual do recurso.", requestId: "r1" };
  const enviar = vi.fn<typeof fetch>().mockResolvedValue(Response.json(erro, { status: 409 }));
  const args = { ...params, recurso: [id] };
  expect((await relayOrcamentos(montar("http://localhost:4000"), base, args, enviar)).status).toBe(403);
  expect(enviar).not.toHaveBeenCalled();
  const resposta = await relayOrcamentos(montar(base), base, args, enviar);
  expect(resposta.status).toBe(409);
  expect(resposta.headers.get("cache-control")).toContain("no-store");
  expect(await resposta.json()).toEqual(erro);
  expect(JSON.parse(String(enviar.mock.calls[0][1]?.body))).toEqual(payload);
});

test("emissão exige POST com Origin local e UUID", async () => {
  const alvo = {...params,recurso:[crypto.randomUUID(),"emitir"]};
  const enviar=vi.fn(async()=>Response.json({versaoComercial:1},{status:201}));
  expect((await relayOrcamentos(request("https://externo.com"),base,alvo,enviar)).status).toBe(403);
  expect((await relayOrcamentos(request(),base,alvo,enviar)).status).toBe(201);
  expect(enviar).toHaveBeenCalledTimes(1);
});

test("protege revisão e histórico por método, versão e origem", async () => {
  const id = crypto.randomUUID();
  const enviar = vi.fn(async () => Response.json({ estado: "SUBSTITUIDA" }));
  const get = new Request(base, { headers: request().headers });
  for (const recurso of [
    [id, "versoes", "1"],
    [id, "revisao"],
  ]) {
    const resposta = await relayOrcamentos(
      get,
      base,
      { ...params, recurso },
      enviar,
    );
    expect(resposta.status).toBe(200);
    expect(resposta.headers.get("cache-control")).toContain("no-store");
  }
  for (const acao of ["revisar", "descartar", "cancelar"]) {
    const alvo = { ...params, recurso: [id, acao] };
    expect(
      (
        await relayOrcamentos(
          request("https://externo.com"),
          base,
          alvo,
          enviar,
        )
      ).status,
    ).toBe(403);
    expect((await relayOrcamentos(request(), base, alvo, enviar)).status).toBe(
      200,
    );
  }
  expect(
    (
      await relayOrcamentos(
        get,
        base,
        { ...params, recurso: [id, "versoes", ".."] },
        enviar,
      )
    ).status,
  ).toBe(404);
  expect(enviar).toHaveBeenCalledTimes(5);
});

test("pesquisa consolidada protege o corpo e recusa comandos, revisão e query pessoal", async () => {
  const enviar = vi.fn().mockResolvedValue(Response.json({ itens: [] }));
  const empresaId = params.empresaId;
  const id = crypto.randomUUID();
  const pesquisar = { empresaId, recurso: ["pesquisar"] };
  const corpo = JSON.stringify({ documento: "52998224725" });
  const req = new Request(request(), { body: corpo });
  expect((await relayOrcamentos(req, base, pesquisar, enviar)).status).toBe(
    200,
  );
  expect(String(enviar.mock.calls[0][0])).toBe(
    base + "/empresas/" + empresaId + "/orcamentos/pesquisar",
  );
  expect(JSON.parse(enviar.mock.calls[0][1].body)).toEqual({
    documento: "52998224725",
  });
  expect(
    (
      await relayOrcamentos(
        request("http://localhost:4000"),
        base,
        pesquisar,
        enviar,
      )
    ).status,
  ).toBe(403);
  for (const recurso of [
    [],
    ["produtos"],
    [id, "revisar"],
    [id, "cancelar"],
    [id, "emitir"],
  ]) {
    expect(
      (await relayOrcamentos(request(), base, { empresaId, recurso }, enviar))
        .status,
    ).toBe(404);
  }
  expect(
    (
      await relayOrcamentos(
        new Request(base + "?documento=52998224725"),
        base,
        { empresaId },
        enviar,
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await relayOrcamentos(
        new Request(base),
        base,
        { empresaId, recurso: [id, "revisao"] },
        enviar,
      )
    ).status,
  ).toBe(404);
  expect(enviar).toHaveBeenCalledTimes(1);
});

test("só aceita PDF privado por versão, com sessão na filial ou no consolidado",async()=>{
 const recurso=[crypto.randomUUID(),"versoes","2","pdf"];
 const req=new Request(base,{headers:{cookie:"korus_session="+"a".repeat(43)}});
 const enviar=vi.fn<typeof fetch>();
 const args={...params,recurso};
 expect((await relayOrcamentos(new Request(base),base,args,enviar)).status).toBe(401);
 expect((await relayOrcamentos(req,base,{...params,recurso:[recurso[0],"pdf"]},enviar)).status).toBe(404);
 expect((await relayOrcamentos(request(),base,args,enviar)).status).toBe(404);
 expect(enviar).not.toHaveBeenCalled();
 for(const filialId of [params.filialId,undefined]){
 enviar.mockResolvedValueOnce(new Response("%PDF-1.7\n%%EOF",{headers:{"content-type":"application/pdf","content-disposition":'inline; filename="ORC-000123-v2.pdf"'}}));
 const res=await relayOrcamentos(req,base,{...args,filialId},enviar);
 expect(res.headers.get("cache-control")).toContain("no-store");
 expect(res.headers.get("content-type")).toBe("application/pdf");
 expect(await res.text()).toContain("%PDF-");
 }
 enviar.mockResolvedValueOnce(new Response("<script>",{headers:{"content-type":"text/html"}}));
 expect((await relayOrcamentos(req,base,args,enviar)).status).toBe(503);
 enviar.mockResolvedValueOnce(Response.json({statusCode:403,code:"MODULE_DISABLED",message:"Indisponível",requestId:"r1"},{status:403}));
 expect((await (await relayOrcamentos(req,base,args,enviar)).json()).code).toBe("MODULE_DISABLED");
});

test("confirma somente na filial, com Origin e resposta privada", async () => {
  const vendaId = crypto.randomUUID();
  const enviar = vi.fn(async () => Response.json({ vendaId, estado: "EM_ANDAMENTO" }, { status: 201 }));
  const args = { ...params, recurso: [crypto.randomUUID(), "converter"] };
  expect((await relayOrcamentos(request(), base, { ...args, filialId: undefined }, enviar)).status).toBe(404);
  expect((await relayOrcamentos(request("https://externo.test"), base, args, enviar)).status).toBe(403);
  expect(enviar).not.toHaveBeenCalled();
  const resposta = await relayOrcamentos(request(), base, args, enviar);
  expect(resposta.status).toBe(201);
  expect(resposta.headers.get("cache-control")).toContain("no-store");
  expect((await resposta.json()).vendaId).toBe(vendaId);
});
