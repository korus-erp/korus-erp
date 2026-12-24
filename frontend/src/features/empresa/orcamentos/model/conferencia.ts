export type Origem = {
  empresaId: string;
  filialId: string;
  id: string;
  versaoAtual: number;
  versaoComercial: number;
};
export type Selecao = {
  caixaId: string;
  distribuicao: {
    produtoId: string;
    localId: string;
    quantidade: number;
    unidades?: string[];
  }[];
};
export type Conferencia = {
  numero: string;
  versaoAtual: number;
  versaoComercial: number;
  validadeAte: string;
  frete: string;
  total: string;
  situacaoCliente: "SEM_VINCULO" | "SEM_ACESSO" | "INDISPONIVEL" | "VINCULADO";
  cliente: { id: string; nome: string | null; documento: string } | null;
  caixas: { id: string; abertaEm: string }[];
  itens: {
    produtoId: string;
    nome: string;
    quantidade: number;
    precoUnitario: string;
    total: string;
    precoAtual: string | null;
    divergente: boolean;
    controle: "QUANTIDADE" | "UNIDADES" | null;
    disponivel: number;
    locais: {
      localId: string;
      descricao: string;
      disponivel: number;
      unidades: string[];
    }[];
  }[];
  impedimentos: string[];
  apta: boolean;
};

export const orientacao: Record<string, string> = {
  EXPIRADO: "Proposta expirada. Revise e emita novamente.",
  CANCELADO: "Orçamento cancelado.",
  SUBSTITUIDA: "Versão substituída. Consulte a emissão vigente.",
  REVISAO: "Emita ou descarte a revisão em andamento antes de continuar.",
  EM_CONVERSAO: "Já existe uma tentativa em andamento.",
  CONVERTIDO: "Orçamento já convertido.",
  FRETE: "Revise a proposta e emita uma versão sem frete para retirada.",
  PRODUTO: "Há produto indisponível no catálogo. Revise a proposta.",
  SALDO: "Saldo insuficiente para atender a proposta inteira.",
  CAIXA: "Selecione um caixa aberto desta filial.",
  DISTRIBUICAO:
    "Confira se os locais e unidades atendem à quantidade integral de cada produto.",
};

export class UnidadeRepetida extends Error {}

type OrigemDistribuicao = Pick<
  Conferencia["itens"][number],
  "produtoId" | "controle"
> & { locais: { localId: string }[] };

export function distribuir(
  itens: OrigemDistribuicao[],
  campos: Pick<FormData, "get" | "getAll">,
): Selecao["distribuicao"] {
  const escolhidas = new Set<string>();
  const linhas: Selecao["distribuicao"] = [];
  for (const { produtoId, controle, locais } of itens) {
    for (const { localId } of locais) {
      const chave = produtoId + localId;
      if (controle === "UNIDADES") {
        const unidades = campos.getAll(chave).map(String);
        for (const unidade of unidades) {
          if (escolhidas.has(unidade))
            throw new UnidadeRepetida(
              "A mesma unidade foi selecionada mais de uma vez. Confira os locais.",
            );
          escolhidas.add(unidade);
        }
        if (unidades.length)
          linhas.push({
            produtoId,
            localId,
            quantidade: unidades.length,
            unidades,
          });
      } else {
        const quantidade = Number(campos.get(chave));
        if (quantidade) linhas.push({ produtoId, localId, quantidade });
      }
    }
  }
  return linhas;
}
