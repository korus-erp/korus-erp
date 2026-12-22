"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { Activity, ArrowDownLeft, ArrowRight, ArrowRightLeft, ArrowUpRight, Boxes, Package, PackagePlus, RefreshCw, Truck, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageTitle } from "@/components/ui/page-title";
import { ResponsiveRecordContent } from "@/components/ui/record-card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { rotuloDoPerfil, type ContextoEmpresa } from "@/features/empresa/shell/model/empresa-context";
import { formatarDia, type DashboardData, type DashboardDia } from "../model/dashboard-data";
import type { CodigoModulo } from "@/features/session/model/session";
import { consultarDashboard } from "../services/dashboard-service";

type View = { status: "loading" } | { status: "error" } | { status: "ready"; data: DashboardData };
const number = new Intl.NumberFormat("pt-BR");
const timestamp = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

function Metric({ label, value, detail, icon: Icon }: { label: string; value: number; detail: string; icon: LucideIcon }) {
  return <Card className="p-5">
    <div className="flex items-start justify-between gap-4"><p className="text-sm font-medium text-muted">{label}</p><span className="grid size-9 shrink-0 place-items-center rounded-control bg-primary-soft text-ink"><Icon size={18} aria-hidden="true" /></span></div>
    <p className="mt-3 text-3xl font-bold tracking-tight text-ink tabular-nums">{number.format(value)}</p>
    <p className="mt-1 text-xs text-muted">{detail}</p>
  </Card>;
}

function DailyChart({ title, description, serie, kind }: { title: string; description: string; serie: DashboardDia[]; kind: "produtos" | "movimentos" }) {
  const values = serie.map((day) => kind === "produtos" ? (day.produtos ?? 0) : (day.entradas ?? 0) + (day.saidas ?? 0) + (day.ajustes ?? 0));
  const total = values.reduce((sum, value) => sum + value, 0);
  const maximum = Math.max(1, ...values);
  return <Card className="min-w-0 p-5 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-base font-semibold text-ink">{title}</h2><p className="mt-1 text-sm text-muted">{description}</p></div><Badge tone="info">{number.format(total)} no período</Badge></div>
    {total === 0 ? <div className="mt-6"><EmptyState title="Nenhum registro no período" description="O gráfico aparecerá quando houver dados neste intervalo." /></div> :
      <div className="mt-6 overflow-x-auto">
        <div className="flex h-48 min-w-[30rem] items-end gap-1.5 border-b border-line pb-1" role="img" aria-label={`${title}: ${number.format(total)} entre ${formatarDia(serie[0].dia)} e ${formatarDia(serie[serie.length - 1].dia)}`}>
          {serie.map((day, index) => <span key={day.dia} className={`min-w-0 flex-1 rounded-t-sm ${kind === "produtos" ? "bg-primary" : "bg-secondary"} ${values[index] === 0 ? "opacity-0" : ""}`} style={{ height: `${values[index] === 0 ? 0 : Math.max(4, values[index] / maximum * 100)}%` } as CSSProperties} />)}
        </div>
        <div className="mt-2 flex min-w-[30rem] justify-between text-xs text-muted"><span>{formatarDia(serie[0].dia)}</span><span>{formatarDia(serie[serie.length - 1].dia)}</span></div>
        <table className="sr-only"><caption>{title} por dia</caption><thead><tr><th scope="col">Data</th><th scope="col">Quantidade</th></tr></thead><tbody>{serie.map((day, index) => <tr key={day.dia}><th scope="row">{formatarDia(day.dia)}</th><td>{values[index]}</td></tr>)}</tbody></table>
      </div>}
    {kind === "movimentos" && total > 0 && <p className="mt-4 text-xs text-muted">Entradas: {number.format(serie.reduce((n, d) => n + (d.entradas ?? 0), 0))} · Saídas: {number.format(serie.reduce((n, d) => n + (d.saidas ?? 0), 0))} · Ajustes: {number.format(serie.reduce((n, d) => n + (d.ajustes ?? 0), 0))}</p>}
  </Card>;
}

export function DashboardContent({ data, contexto }: { data: DashboardData; contexto: ContextoEmpresa }) {
  const consolidado = contexto.filial.status === "nao-selecionada";
  const filialParam = contexto.perfil === "ADMINISTRADOR" && contexto.filial.status === "selecionada" ? `?filialId=${encodeURIComponent(contexto.filial.filialId)}` : "";
  return <div className="space-y-6">
    <div className={`grid gap-4 sm:grid-cols-2 ${consolidado ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}>
      {(consolidado || !data.serie) && <Metric label="Filiais ativas" value={data.filiaisAtivas} detail="Total de filiais incluídas nesta visão" icon={Boxes} />}
      {data.produtosAtivos !== undefined && <Metric label="Produtos ativos" value={data.produtosAtivos} detail={consolidado ? "Cadastros nas filiais ativas" : "Cadastros atuais nesta filial"} icon={Package} />}
      {data.produtosCriados !== undefined && <Metric label="Produtos criados" value={data.produtosCriados} detail={`Últimos ${data.periodoDias} dias, inclusive excluídos depois`} icon={PackagePlus} />}
      {data.movimentos !== undefined && <Metric label="Movimentações" value={data.movimentos} detail={`Registros dos últimos ${data.periodoDias} dias`} icon={Activity} />}
      {data.unidadesDisponiveisLoja !== undefined && <Metric label="Unidades disponíveis" value={data.unidadesDisponiveisLoja} detail="Estoque próprio na loja, saldo atual" icon={Boxes} />}
    </div>
    {data.serie && <div className="grid gap-4 xl:grid-cols-2">
      {data.produtosAtivos !== undefined && <DailyChart title="Criação de produtos" description="Cadastros por dia, no horário de Brasília" serie={data.serie} kind="produtos" />}
      {data.movimentos !== undefined && <DailyChart title="Movimentações de estoque" description="Entradas, saídas e ajustes por dia" serie={data.serie} kind="movimentos" />}
    </div>}
    {data.recentes && <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-semibold text-ink">Movimentações recentes</h2><p className="mt-1 text-sm text-muted">Últimos registros {consolidado ? "das filiais ativas" : "da filial"}, independentemente do período selecionado</p></div>{!consolidado && <Link href={`/app/estoque${filialParam}`} className="inline-flex items-center gap-1 rounded-control text-sm font-semibold text-ink underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-strong">Ver histórico <ArrowRight size={16} aria-hidden="true" /></Link>}</div>
        {data.recentes.length === 0 ? <div className="mt-5"><EmptyState title="Nenhuma movimentação" description={consolidado ? "Ainda não há registros nas filiais ativas." : "Ainda não há entradas, saídas ou ajustes registrados nesta filial."} /></div> :
          <ol className="mt-5 divide-y divide-line">{data.recentes.map((item) => {
            const Icon = item.tipo === "ENTRADA" ? ArrowDownLeft : item.tipo === "SAIDA" ? ArrowUpRight : ArrowRightLeft;
            const label = item.tipo === "ENTRADA" ? "Entrada" : item.tipo === "SAIDA" ? "Saída" : `Ajuste de ${item.sentido === "AUMENTO" ? "aumento" : "redução"}`;
            return <li key={item.id} className="xl:flex xl:items-center xl:gap-3 xl:py-3 xl:first:pt-0 xl:last:pb-0"><ResponsiveRecordContent title={item.produto} fields={[{ label: "Operação", value: label }, { label: "Quantidade", value: number.format(item.quantidade) + " un." }, { label: "Data e hora", value: timestamp.format(new Date(item.ocorridoEm)) }, ...(consolidado ? [{ label: "Filial", value: item.filial }] : [])]} desktop={<><span className="grid size-9 shrink-0 place-items-center rounded-control bg-subtle text-muted"><Icon size={17} aria-hidden="true" /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-ink">{item.produto}</p><p className="text-xs text-muted">{consolidado && <>{item.filial} · </>}{label} · {timestamp.format(new Date(item.ocorridoEm))}</p></div><span className="shrink-0 text-sm font-semibold text-ink tabular-nums">{number.format(item.quantidade)} un.</span></>} /></li>;
          })}</ol>}
      </Card>
      <Card className="p-5 sm:p-6"><div className="flex items-start justify-between gap-3"><span className="grid size-9 place-items-center rounded-control bg-subtle text-muted"><Truck size={18} aria-hidden="true" /></span><Badge>Indisponível</Badge></div><h2 className="mt-4 text-base font-semibold text-ink">Movimentações em trânsito</h2><p className="mt-2 text-sm leading-6 text-muted">Estamos desenvolvendo uma nova funcionalidade, em breve um gráfico para exibir essas movimentações.</p></Card>
    </div>}
  </div>;
}

export function EmpresaDashboardScreen({ contexto, capacidades }: {
  contexto: ContextoEmpresa;
  capacidades: readonly CodigoModulo[];
}) {
  const filialId = contexto.filial.status === "selecionada" ? contexto.filial.filialId : null;
  const [periodo, setPeriodo] = useState<7 | 30>(30);
  const [refresh, setRefresh] = useState(0);
  const [view, setView] = useState<View>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    consultarDashboard(contexto.empresaId, filialId, periodo, controller.signal).then(
      (data) => { if (!controller.signal.aborted) setView({ status: "ready", data }); },
      () => { if (!controller.signal.aborted) setView({ status: "error" }); },
    );
    return () => controller.abort();
  }, [contexto.empresaId, filialId, periodo, refresh]);
  const catalogo = capacidades.includes("CATALOGO");
  const estoque = capacidades.includes("ESTOQUE");
  const nomeFilial = contexto.filial.status === "selecionada" ? contexto.filial.nome ?? "Filial selecionada" : "Todas as filiais";
  return <section aria-labelledby="empresa-dashboard-title" className="w-full min-w-0 space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><PageTitle id="empresa-dashboard-title">Visão geral</PageTitle><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Produtos e estoque com dados registrados no Korus. {rotuloDoPerfil(contexto.perfil)} · {nomeFilial}.</p></div>
      <div className="flex items-center gap-2"><label htmlFor="dashboard-periodo" className="text-sm font-medium text-ink">Período</label><select id="dashboard-periodo" className="select-control w-28" value={periodo} onChange={(event) => { setView({ status: "loading" }); setPeriodo(Number(event.target.value) as 7 | 30); }}><option value={7}>7 dias</option><option value={30}>30 dias</option></select><Button size="icon" variant="secondary" aria-label="Atualizar dashboard" onClick={() => { setView({ status: "loading" }); setRefresh((n) => n + 1); }}><RefreshCw size={17} aria-hidden="true" /></Button></div>
    </div>
    {view.status === "loading" ? <LoadingState message="Carregando dashboard…" /> : view.status === "error" ? <ErrorState onRetry={() => { setView({ status: "loading" }); setRefresh((n) => n + 1); }} /> : <DashboardContent data={{
      ...view.data,
      ...(catalogo ? {} : { produtosAtivos: undefined, produtosCriados: undefined }),
      ...(estoque ? {} : { movimentos: undefined, unidadesDisponiveisLoja: undefined, recentes: undefined }),
      ...(catalogo || estoque ? {} : { serie: undefined }),
    }} contexto={contexto} />}
  </section>;
}
