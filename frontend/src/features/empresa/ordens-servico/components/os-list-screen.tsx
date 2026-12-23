"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageTitle } from "@/components/ui/page-title";
import { Input } from "@/components/ui/input";
import { MaskedInput } from "@/components/ui/masked-input";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RecordActions } from "@/components/ui/record-actions";
import { formatarData, situacoes, situacaoTexto, type Pagina } from "../model/os";
import { listarOs, mensagemOs, OsRequestError } from "../services/os-http";
import { useOsFiltros } from "./os-filtros-context";
export function OsListScreen({ usuarioId, filialId, administrador, query }: { usuarioId: string; filialId: string | null; administrador: boolean; query: string }) {
  const router = useRouter();
  const filtrosOs = useOsFiltros();
  const initial = new URLSearchParams(query);
  const aplicado = filtrosOs.consultar(initial.get("filtro"), usuarioId);
  const [busca, setBusca] = useState(aplicado?.busca ?? ""), [cpf, setCpf] = useState(aplicado?.cpf ?? ""), [situacao, setSituacao] = useState(initial.get("situacao") ?? "");
  const [data, setData] = useState<Pagina | null>(null), [error, setError] = useState<string | null>(null), [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController(), filters = new URLSearchParams(query);
    filters.delete("filialId");
    filters.delete("contextoFiliais");
    filters.delete("filtro");
    if (aplicado?.busca) filters.set("busca", aplicado.busca);
    if (aplicado?.cpf) filters.set("cpf", aplicado.cpf);
    listarOs(filialId, filters, fetch, controller.signal).then(value => { if (!controller.signal.aborted) { setData(value); setError(null); } }, reason => { if (!controller.signal.aborted) setError(mensagemOs(reason)); });
    return () => controller.abort();
  }, [filialId, query, retry, aplicado]);
  const change = (patch: Record<string, string>) => { const p = new URLSearchParams(query); for (const [key, value] of Object.entries(patch)) { if (value) p.set(key, value); else p.delete(key); } router.push(`/app/ordens-servico?${p}`); };
  const filter = (event: FormEvent) => {
    event.preventDefault();
    const valores = { busca: busca.trim(), cpf: cpf.trim() };
    const filtro = valores.busca || valores.cpf ? filtrosOs.salvar(usuarioId, valores) : "";
    change({ filtro, situacao, pagina: "" });
  };
  const current = Number(initial.get("pagina") ?? "1");
  return <main className="space-y-6">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><PageTitle>Ordens de serviço</PageTitle><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{administrador && !filialId ? "Consulte as ordens de serviço de todas as filiais ativas. Selecione uma filial para abrir uma nova ordem." : "Consulte e acompanhe as ordens de serviço da filial ativa."}</p></div>{filialId && <Link className="inline-flex min-h-10 items-center rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus-visible:ring-2 focus-visible:ring-primary-strong" href={`/app/ordens-servico/nova?filialId=${encodeURIComponent(filialId)}`}>Abrir Ordem de Serviço</Link>}</header>
    <Card className="overflow-hidden xl:contents"><div className="border-b border-line p-4 xl:rounded-card xl:border xl:bg-surface xl:shadow-card"><form onSubmit={filter} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_12rem_13rem_auto]"><label className="text-sm font-medium text-ink">Busca<Input value={busca} onChange={e => setBusca(e.target.value)} maxLength={100} placeholder="Cliente ou aparelho" /></label><label className="text-sm font-medium text-ink">CPF<MaskedInput mask="cpf" value={cpf} onChange={setCpf} placeholder="CPF completo" /></label><label className="text-sm font-medium text-ink">Situação<select className="min-h-10 w-full rounded-control border border-line bg-surface px-3 focus-visible:ring-2 focus-visible:ring-primary-strong" value={situacao} onChange={e => setSituacao(e.target.value)}><option value="">Todas</option>{situacoes.map(s => <option key={s} value={s}>{situacaoTexto[s]}</option>)}</select></label><Button type="submit" className="self-end">Filtrar</Button></form></div>
    <div className="xl:mt-6 xl:overflow-hidden xl:rounded-card xl:border xl:border-line xl:bg-surface xl:shadow-card">{error ? <ErrorState title={error === mensagemOs(new OsRequestError("forbidden")) ? "Acesso negado" : "Falha ao consultar OS"} description={error} onRetry={() => { setData(null); setError(null); setRetry(x => x + 1); }} /> : !data ? <LoadingState message="Carregando ordens de serviço" /> : !data.itens.length ? <EmptyState title="Nenhuma OS encontrada" description="Ajuste os filtros ou abra uma OS na filial ativa." /> : (
      <Table aria-label="Ordens de serviço">
        <TableHeader><TableRow>
          <TableHead>Cliente</TableHead><TableHead>Aparelho</TableHead><TableHead>Situação</TableHead><TableHead>Abertura</TableHead>
          <TableHead mobileRole="actions">Ações</TableHead>
        </TableRow></TableHeader>
        <TableBody>{data.itens.map(os => <TableRow key={os.id}>
          <TableCell>{os.cliente.nome}</TableCell>
          <TableCell>{[os.aparelho.marca, os.aparelho.modelo].filter(Boolean).join(" ") || "Identificador registrado"}</TableCell>
          <TableCell><Badge>{situacaoTexto[os.situacao]}</Badge></TableCell>
          <TableCell>{formatarData(os.criadaEm)}</TableCell>
          <TableCell><RecordActions record={os.cliente.nome} actions={[{
            label: "Ver detalhe",
            href: `/app/ordens-servico/${os.id}?${new URLSearchParams({ ...Object.fromEntries(initial), ...(filialId ? { filialId } : {}) })}`,
          }]} /></TableCell>
        </TableRow>)}</TableBody>
      </Table>
    )}</div>
    {data && data.total > data.limite && <nav aria-label="Paginação" className="flex flex-wrap items-center justify-center gap-3 border-t border-line p-4 xl:mt-6 xl:border-0 xl:p-0"><Button variant="secondary" disabled={current <= 1} onClick={() => change({ pagina: String(current - 1) })}>Anterior</Button><span className="text-sm text-muted">Página {data.pagina} de {Math.ceil(data.total / data.limite)}</span><Button variant="secondary" disabled={current >= Math.ceil(data.total / data.limite)} onClick={() => change({ pagina: String(current + 1) })}>Próxima</Button></nav>}
    </Card>
  </main>;
}
