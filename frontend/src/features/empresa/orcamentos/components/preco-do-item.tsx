import { reais, type ComparacaoPreco, type EscolhaPreco, type Item } from "../model/orcamento";

const dataHora = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

export function PrecoDoItem({
  item,
  comparacao,
  novoIndisponivel,
  mudou,
  escolha,
  podeAutorizar,
  escolher,
}: {
  item: Item;
  comparacao?: ComparacaoPreco;
  novoIndisponivel: boolean;
  mudou: boolean;
  escolha: EscolhaPreco;
  podeAutorizar: boolean;
  escolher: (escolha: EscolhaPreco) => void;
}) {
  if (novoIndisponivel) {
    return <p className="text-sm text-danger">Produto excluído. Remova ou substitua antes de salvar.</p>;
  }
  if (!comparacao) return reais(item.precoUnitario);
  if (!comparacao.vigente) {
    return (
      <div className="space-y-1">
        <p>{reais(item.precoUnitario)}</p>
        <p className="text-sm text-danger">Produto excluído. Remova ou substitua antes de emitir.</p>
      </div>
    );
  }
  if (!mudou) return reais(item.precoUnitario);
  const opcoes = [
    { id: "VIGENTE", texto: "Preço vigente", valor: comparacao.vigente.precoUnitario },
    { id: "ANTERIOR", texto: "Preço anterior", valor: comparacao.precoAnterior ?? item.precoUnitario },
  ] as const;
  return (
    <fieldset className="space-y-1" aria-describedby={`prazo-preco-${item.produtoId}`}>
      <legend className="text-sm font-semibold">Preço alterado <span className="sr-only">de {item.nome}</span></legend>
      {opcoes.map(({ id, texto, valor }) => (
        <label key={id} className="flex min-h-11 w-fit cursor-pointer items-center gap-2 has-disabled:cursor-not-allowed">
          <input
            type="radio"
            name={`preco-${item.produtoId}`}
            checked={escolha === id}
            disabled={id === "ANTERIOR" && comparacao.exigeExcecao && !podeAutorizar}
            onChange={() => escolher(id)}
          />
          <span>{texto} · {reais(valor)}</span>
        </label>
      ))}
      <p id={`prazo-preco-${item.produtoId}`} className="text-xs text-muted">
        {comparacao.exigeExcecao
          ? comparacao.precoDaProposta
            ? `Estender a condição de ${dataHora.format(new Date(comparacao.preservarAte))} exige Administrador e justificativa.`
            : "Prazo vencido. A preservação exige Administrador e justificativa."
          : `Preço anterior pode ser preservado até ${dataHora.format(new Date(comparacao.preservarAte))} (Brasília).`}
      </p>
    </fieldset>
  );
}
