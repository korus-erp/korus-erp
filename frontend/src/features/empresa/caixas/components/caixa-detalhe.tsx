import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  extratoCaixa, formatarDataCaixa, formatarSaldo, formatarTotalCaixa, meios, meiosPagamento, rotuloCaixa,
  type CaixaDetalhe, type EstadoCaixa, type FechamentoCaixa, type OperacaoCaixa,
} from "../model/caixa";

export function SituacaoCaixa({ estado }: { estado: EstadoCaixa }) {
  return <Badge tone={estado === "ABERTO" ? "success" : "neutral"}>{estado === "ABERTO" ? "Aberto" : "Fechado"}</Badge>;
}

export function ResultadoFechamento({ fechamento }: { fechamento: FechamentoCaixa }) {
  return <Card className="min-w-0 overflow-hidden">
    <div className="space-y-2 p-4 sm:p-6">
      <h3 className="font-semibold">Resultado do fechamento</h3>
      <p className="text-sm text-muted">Valores apurados pelo sistema no momento do fechamento.</p>
    </div>
    <Table aria-label="Conferência registrada" className="min-w-0">
      <TableHeader><TableRow>
        <TableHead mobileRole="title">Meio de pagamento</TableHead>
        <TableHead>Esperado</TableHead>
        <TableHead>Contado</TableHead>
        <TableHead mobileFullWidth>Divergência</TableHead>
      </TableRow></TableHeader>
      <TableBody>{meios.map(meio => {
        const { esperado, contado, diferenca } = fechamento.contagens[meio];
        const falta = diferenca.startsWith("-");
        const divergiu = diferenca !== "0.00";
        return <TableRow key={meio}>
          <TableCell>{meiosPagamento[meio]}</TableCell>
          <TableCell>{formatarSaldo(esperado)}</TableCell>
          <TableCell>{formatarSaldo(contado)}</TableCell>
          <TableCell><span className={cn("font-medium", !divergiu ? "text-success" : falta ? "text-danger" : "text-warning")}>
            {!divergiu ? "Sem divergência" : falta ? `− ${formatarSaldo(diferenca.slice(1))} · Falta` : `+ ${formatarSaldo(diferenca)} · Sobra`}
          </span></TableCell>
        </TableRow>;
      })}</TableBody>
    </Table>
  </Card>;
}

export function DetalheCaixa({ caixa, filial, bloqueado, onOperacao }: {
  caixa: CaixaDetalhe;
  filial: string;
  bloqueado: boolean;
  onOperacao: (operacao: OperacaoCaixa | "fechamento") => void;
}) {
  const { movimentos, totais } = extratoCaixa(caixa);
  return <div className="min-w-0 space-y-4">
    <Card className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{rotuloCaixa(caixa.id)}</h2>
        <SituacaoCaixa estado={caixa.estado} />
      </div>
      <p className="text-sm text-muted">{filial}</p>
      <dl className="grid grid-cols-2 gap-4 text-sm [overflow-wrap:anywhere]">
        <div><dt className="text-xs text-muted">Abertura</dt><dd className="mt-1">{formatarDataCaixa(new Date(caixa.abertaEm))}</dd></div>
        <div><dt className="text-xs text-muted">Responsável pela abertura</dt><dd className="mt-1">{caixa.abertaPorNome ?? "Usuário indisponível"}</dd></div>
        {caixa.fechadoEm && <>
          <div><dt className="text-xs text-muted">Fechamento</dt><dd className="mt-1">{formatarDataCaixa(new Date(caixa.fechadoEm))}</dd></div>
          <div><dt className="text-xs text-muted">Responsável pelo fechamento</dt><dd className="mt-1">{caixa.fechadoPorNome ?? "Usuário indisponível"}</dd></div>
        </>}
      </dl>
    </Card>
    {caixa.estado === "ABERTO" && <div className="flex flex-wrap gap-3">
      <Button className="min-h-11 w-full sm:w-auto" disabled={bloqueado} onClick={() => onOperacao("fechamento")}>Fechar caixa</Button>
      <Button variant="secondary" className="min-h-11 w-full sm:w-auto" disabled={bloqueado} onClick={() => onOperacao("fundos")}>Reforçar fundo</Button>
      <Button variant="secondary" className="min-h-11 w-full sm:w-auto" disabled={bloqueado} onClick={() => onOperacao("sangrias")}>Registrar sangria</Button>
    </div>}
    {caixa.estado === "ABERTO" && caixa.saldoDinheiro != null && <p className="text-sm text-muted">
      Saldo disponível para sangria <strong className="font-semibold text-ink">{formatarSaldo(caixa.saldoDinheiro)}</strong>
    </p>}
    {caixa.fechamento && <ResultadoFechamento fechamento={caixa.fechamento} />}
    {caixa.estado === "FECHADO" && <p className="rounded-control bg-subtle p-4 text-sm text-muted">
      Fundos, sangrias e recebimentos estão indisponíveis neste caixa.
    </p>}
    <Card className="space-y-4 p-4 sm:p-6">
      <h3 className="font-semibold">Resumo financeiro</h3>
      <div className="grid gap-4 min-[1440px]:grid-cols-2">
        <div className="space-y-2 rounded-control bg-subtle p-4">
          <h4 className="text-sm font-semibold">Recebimentos de OS</h4>
          <p className="text-2xl font-semibold tabular-nums [overflow-wrap:anywhere]">{formatarTotalCaixa(totais.recebimentosOs)}</p>
          <p className="text-sm text-muted">Receita de serviços</p>
        </div>
        <div className="space-y-3 rounded-control bg-subtle p-4">
          <h4 className="text-sm font-semibold">Operações em dinheiro</h4>
          <dl className="grid grid-cols-2 gap-4 text-sm [overflow-wrap:anywhere]">
            <div><dt className="text-xs text-muted">Fundo inicial</dt><dd className="mt-1 font-medium">{formatarSaldo(caixa.fundoInicial)}</dd></div>
            <div><dt className="text-xs text-muted">Sangrias</dt><dd className="mt-1 font-medium">{formatarTotalCaixa(totais.sangrias)}</dd></div>
            {totais.reforcos > BigInt(0) && <div><dt className="text-xs text-muted">Reforços de fundo</dt><dd className="mt-1 font-medium">{formatarTotalCaixa(totais.reforcos)}</dd></div>}
          </dl>
          <p className="text-sm text-muted">Fundos e sangrias não compõem a receita de serviços.</p>
        </div>
      </div>
    </Card>
    <Card className="min-w-0 overflow-hidden">
      <div className="space-y-2 p-4 sm:p-6">
        <h3 className="font-semibold">Histórico de movimentações</h3>
        {movimentos.length ? <p className="text-sm text-muted">Do mais recente para o mais antigo.</p>
          : <p className="text-sm text-muted">Nenhuma movimentação registrada.</p>}
      </div>
      {movimentos.length > 0 && <Table aria-label="Histórico de movimentações" className="min-w-0">
        <TableHeader><TableRow>
          <TableHead>Data e hora</TableHead>
          <TableHead mobileRole="title">Movimentação</TableHead>
          <TableHead>Meio</TableHead>
          <TableHead>Valor</TableHead>
          <TableHead mobileFullWidth>Responsável</TableHead>
          <TableHead mobileFullWidth>Motivo</TableHead>
        </TableRow></TableHeader>
        <TableBody>{movimentos.map(movimento => <TableRow key={movimento.id}>
          <TableCell>{formatarDataCaixa(new Date(movimento.ocorridoEm))}</TableCell>
          <TableCell className="font-medium">{movimento.titulo}</TableCell>
          <TableCell>{meiosPagamento[movimento.meio] ?? "Indisponível"}</TableCell>
          <TableCell>{movimento.valorExibido}</TableCell>
          <TableCell className="[overflow-wrap:anywhere]">{movimento.atorNome ?? "Usuário indisponível"}</TableCell>
          <TableCell className="[overflow-wrap:anywhere]">{movimento.motivo ?? "—"}</TableCell>
        </TableRow>)}</TableBody>
      </Table>}
      {caixa.retificacoesOs?.length ? <div className="space-y-2 border-t border-line p-4 sm:p-6">
        <h4 className="font-semibold">Retificações após fechamento</h4>
        <p className="text-sm text-muted">As contagens e os lançamentos originais do fechamento permanecem registrados.</p>
        <ul className="space-y-2 text-sm">{caixa.retificacoesOs.map(retificacao => <li className="break-all" key={retificacao.id}>
          <p>{formatarDataCaixa(new Date(retificacao.ocorridoEm))} · {formatarSaldo(retificacao.valor)}</p>
          <p>OS: {retificacao.osId} · Recebimento original: {retificacao.pagamentoId}</p>
        </li>)}</ul>
      </div> : null}
    </Card>
  </div>;
}
