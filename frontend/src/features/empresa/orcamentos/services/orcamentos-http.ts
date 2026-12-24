import type {
  Detalhe, Documento, Filtros,
  Pagina,
  Produto,
  ResumoLista,
  ItemParaSalvar,
} from "../model/orcamento";

import type { Conferencia, Origem, Selecao } from "../model/conferencia";

export function conferirProposta(origem: Origem, selecao?: Selecao) {
  const { empresaId, filialId, id, versaoAtual, versaoComercial } = origem;
  return enviar<Conferencia>(
    `/api/empresa/empresas/${empresaId}/filiais/${filialId}/orcamentos/${id}/conferir`,
    "POST",
    { versaoEsperada: versaoAtual, comercialEsperada: versaoComercial, ...selecao },
  );
}

export function confirmarConversao(origem: Origem, selecao: Selecao, chaveIdempotencia: string, prosseguirSemCliente: boolean) {
  const { empresaId, filialId, id, versaoAtual, versaoComercial } = origem;
  return enviar<{ vendaId: string }>(
    `/api/empresa/empresas/${empresaId}/filiais/${filialId}/orcamentos/${id}/converter`,
    "POST",
    { versaoEsperada: versaoAtual, comercialEsperada: versaoComercial, ...selecao,
      confirmado: true, chaveIdempotencia, prosseguirSemCliente },
  );
}

export class ErroOrcamento extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(
      code === "MODULE_DISABLED"
        ? "Orçamentos não está habilitado para esta empresa."
        : status === 409
          ? "A proposta ou o catálogo mudou. Confira a versão salva e selecione novamente os produtos alterados."
          : status === 401
            ? "Entre novamente para continuar."
            : status === 403
              ? "Você não tem acesso a esta operação."
              : status === 404
                ? "Registro indisponível nesta filial."
                : status === 400
                  ? "Confira os produtos, quantidades, frete e observações."
                  : "Não foi possível concluir a operação. Tente novamente.",
    );
  }
}
export const mensagem = (erro: unknown) =>
  erro instanceof ErroOrcamento
    ? erro.message
    : "Não foi possível concluir a operação. Tente novamente.";
async function enviar<T>(
  url: string,
  method = "GET",
  dados?: unknown,
): Promise<T> {
  const resposta = await fetch(url, {
    method,
    cache: "no-store",
    headers: dados ? { "Content-Type": "application/json" } : undefined,
    body: dados ? JSON.stringify(dados) : undefined,
  });
  const body = await resposta.json();
  if (!resposta.ok) throw new ErroOrcamento(resposta.status, body.code);
  return body;
}
export function orcamentos(empresaId: string, filialId: string | null, clientesHabilitados: boolean, conversaoHabilitada = false) {
  const escopo = filialId ? `/filiais/${filialId}` : "";
  const base = `/api/empresa/empresas/${empresaId}${escopo}/orcamentos`;
  return {
    somenteLeitura: !filialId,
    pdv: filialId && conversaoHabilitada ? { empresaId, filialId } : null,
    async pdf(d: Documento) {
      const resposta = await fetch(base + "/" + d.id + "/versoes/" + d.versaoComercial + "/pdf", {
        cache: "no-store", redirect: "error",
      });
      if (!resposta.ok) throw new ErroOrcamento(resposta.status, (await resposta.json()).code);
      const arquivo = await resposta.blob();
      if (arquivo.type !== "application/pdf" || !arquivo.size) throw new ErroOrcamento(503);
      return arquivo;
    },
    clientesHabilitados,
    contextoClientes: clientesHabilitados && filialId ? { empresaId, filialId } : null,
    listar: (pagina: number, filtros: Filtros) =>
      Object.keys(filtros).length ? enviar<Pagina<ResumoLista>>(base + "/pesquisar", "POST", { ...filtros, pagina }) :
      enviar<Pagina<ResumoLista>>(base + "?pagina=" + pagina),
    consultar: (id: string) => enviar<Detalhe | Documento>(base + "/" + id),
    versao: (id:string,numero:number)=>enviar<Documento>(base+"/"+id+"/versoes/"+numero),
    revisao: (id:string)=>enviar<Detalhe>(base+"/"+id+"/revisao"),
    cancelar: (d: Detalhe | Documento, chaveIdempotencia: string, justificativa: string) =>
      enviar<{ estado: "CANCELADO"; versao: number }>(base + "/" + d.id + "/cancelar", "POST", {
        chaveIdempotencia,
        versaoEsperada: "versaoAtual" in d ? d.versaoAtual : d.versao,
        comercialEsperada: "versaoComercial" in d ? d.versaoComercial : null,
        confirmado: true,
        justificativa,
      }),
    revisar: (d:Documento,chaveIdempotencia:string,justificativa?:string)=>
      enviar<{versao:number}>(base+"/"+d.id+(justificativa===undefined?"/revisar":"/descartar"),"POST",{
        chaveIdempotencia,versaoEsperada:d.versaoAtual,...(justificativa===undefined?{}:{confirmado:true,justificativa}),
      }),
    emitir: (atual: Detalhe, chaveIdempotencia: string, validade: string, itens: ItemParaSalvar[], justificativaPreco?: string) =>
      enviar<Documento>(base + "/" + atual.id + "/emitir", "POST", {
        chaveIdempotencia, validade, versaoEsperada: atual.versao, justificativaPreco,
        itens: itens.map(({produtoId, referencia, escolhaPreco}) => ({produtoId, referencia, escolhaPreco})),
      }),
    buscar: (busca: string, pagina: number) =>
      enviar<Pagina<Produto>>(base + "/produtos", "POST", {
        busca,
        pagina,
        limite: 5,
      }),
    async conferirNovos(produtoIds: string[]) {
      const lotes = [produtoIds.slice(0, 100), produtoIds.slice(100)].filter((lote) => lote.length);
      const resultados = await Promise.all(lotes.map((lote) =>
        enviar<Pagina<Produto>>(base + "/produtos", "POST", { produtoIds: lote, limite: 100 }),
      ));
      return resultados.flatMap((pagina) => pagina.itens);
    },
    salvar: (
      atual: Detalhe | null,
      chaveIdempotencia: string,
      itens: ItemParaSalvar[],
      frete: string,
      observacoes: string,
      clienteId?: string | null,
      justificativaPreco?: string,
    ) =>
      enviar<Detalhe>(
        atual ? base + "/" + atual.id : base,
        atual ? "PATCH" : "POST",
        {
          chaveIdempotencia,
          clienteId,
          versaoEsperada: atual?.versao,
          frete,
          observacoes: observacoes || null,
          justificativaPreco,
          itens: itens.map(({ produtoId, quantidade, referencia, escolhaPreco }) => ({
            produtoId,
            quantidade,
            referencia,
            escolhaPreco,
          })),
        },
      ),
  };
}
export type Api = ReturnType<typeof orcamentos>;
