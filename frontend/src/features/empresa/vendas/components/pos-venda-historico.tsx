import { RecordActions } from "@/components/ui/record-actions";
import { Card } from "@/components/ui/card";
import { RecordCardContent, ResponsiveRecordContent } from "@/components/ui/record-card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { formatarSaldo, rotuloCaixa, meiosPagamento } from "@/features/empresa/caixas/model/caixa";
import { dataVenda, type DetalheVenda, type OperacaoPos } from "../model/historico";

export function PosVendaHistorico({ venda, onComprovante, onInspecionar }: {
  venda: DetalheVenda;
  onComprovante: (operacaoId: string) => void;
  onInspecionar?: (origem: OperacaoPos) => void;
}) {
  return <Card><h2 className="p-5 text-lg font-semibold">Cancelamentos, devoluções e inspeções</h2><ul className="divide-y divide-line">{venda.posVenda?.map((op, index) => {
    const itens = <Table aria-label={`Itens da operação ${index + 1}`}><TableHeader><TableRow><TableHead>Produto</TableHead><TableHead>Quantidade</TableHead><TableHead>Pendente de inspeção</TableHead><TableHead>Valor</TableHead><TableHead>Unidade vendida</TableHead></TableRow></TableHeader><TableBody>{op.itens.map(i => <TableRow key={i.id}><TableCell>{venda.itens.find(item => item.id === i.itemVendaId)?.nomeProduto ?? "Item da venda"}</TableCell><TableCell>{i.quantidade}</TableCell><TableCell>{i.pendente}</TableCell><TableCell>{formatarSaldo(i.valor)}</TableCell><TableCell>{i.unidadeId ? "Unidade …" + i.unidadeId.slice(-8) : "Por quantidade"}</TableCell></TableRow>)}</TableBody></Table>;
    const inspecoes = <ul className="divide-y divide-line">{op.itens.flatMap(i => i.inspecoes.map(s => {
      const ficha = { title: `${venda.itens.find(item => item.id === i.itemVendaId)?.nomeProduto ?? "Item da venda"} · ${s.resultado === "APTO_REVENDA" ? "APTA para revenda" : "INAPTA para revenda"}`,
        fields: [{ label: "Quantidade", value: s.quantidade }, { label: "Data e hora", value: dataVenda(s.ocorridoEm) }, { label: "Responsável", value: s.atorNome ?? "Nome indisponível" }, { label: "Versão", value: s.versao },
          { label: "Local de reposição (cadastro atual)", value: s.localDescricao ?? (s.localId ? "Local indisponível" : "Sem reposição") }, { label: "Entrada de estoque", value: s.movimentoId ? "Entrada …" + s.movimentoId.slice(-8).toUpperCase() : "Sem entrada" },
          { label: "Condição", value: s.condicao ?? "Consulta restrita", fullWidth: true }, { label: "Destinação", value: s.destinacao ?? "Consulta restrita", fullWidth: true }] };
      return <li key={s.id} className="px-4"><ResponsiveRecordContent {...ficha} desktop={<div className="py-4"><RecordCardContent {...ficha} /></div>} /></li>;
    }))}</ul>;
    const title = `${op.acao === "CANCELAR_CONCLUIDA" ? "Cancelamento" : "Devolução"} ${index + 1}`;
    const ficha = { title,
      fields: [{ label: "Data e hora", value: dataVenda(op.ocorridoEm) }, { label: "Caixa do estorno", value: rotuloCaixa(op.caixaId) }, { label: "Responsável", value: op.atorNome ?? "Nome indisponível" }, { label: "Versão", value: op.versao }, { label: "Total estornado", value: formatarSaldo(op.total) },
        { label: "Justificativa", value: op.justificativa ?? "Consulta restrita", fullWidth: true },
        { label: "Estornos", value: op.estornos.map(e => `${meiosPagamento[e.meio]} · ${formatarSaldo(e.valor)}`).join("; ") || "Sem valor a estornar", fullWidth: true },
        { label: "Itens retornados", value: itens, fullWidth: true }, { label: "Inspeções registradas", value: inspecoes, fullWidth: true }],
      actions: <RecordActions record={title} actions={[
        { label: "Ver comprovante", ariaLabel: `Ver comprovante de ${title.toLowerCase()}`, onAction: () => onComprovante(op.id) },
        !!onInspecionar && op.itens.some(i => i.pendente > 0) && {
          label: "Inspecionar itens pendentes", ariaLabel: `Inspecionar itens pendentes da operação ${index + 1}`,
          onAction: () => onInspecionar(op),
        },
      ]} /> };
    return <li key={op.id} className="px-4"><ResponsiveRecordContent {...ficha} desktop={<div className="py-4"><RecordCardContent {...ficha} /></div>} /></li>;
  })}</ul></Card>;
}
