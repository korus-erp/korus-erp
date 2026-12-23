"use client";

import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageTitle } from "@/components/ui/page-title";
import { Pagination, PaginationContent, PaginationItem, PaginationNext, PaginationPrevious } from "@/components/ui/pagination";
import { RecordCardContent } from "@/components/ui/record-card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { useConsultaCaixa } from "../hooks/use-consulta-caixa";
import { type CaixaDetalhe, type FechamentoCaixa, type OperacaoCaixa, formatarDataCaixa, rotuloCaixa } from "../model/caixa";
import { caixaUrl, consultarCaixa, listarCaixas } from "../services/caixas-http";
import { CaixaOperacao } from "./caixa-operacao";
import { CaixaFechamento } from "./caixa-fechamento";
import { DetalheCaixa, ResultadoFechamento, SituacaoCaixa } from "./caixa-detalhe";

const LIMITE = 10;
const ERRO_LISTAGEM = "Não foi possível carregar os caixas";
const ERRO_DETALHE = "Não foi possível consultar o caixa";
const filtros = [
  { valor: "", label: "Todos" }, { valor: "ABERTO", label: "Abertos" }, { valor: "FECHADO", label: "Fechados" },
] as const;
type Filtro = typeof filtros[number]["valor"];

export function CaixasScreen({ filialId, filialNome, administrador }: {
  filialId: string;
  filialNome?: string;
  administrador: boolean;
}) {
  const [filtro, setFiltro] = useState<Filtro>("");
  const [pagina, setPagina] = useState(1);
  const [consulta, setConsulta] = useState(0);
  const [consultaDetalhe, setConsultaDetalhe] = useState(0);
  const [selecionado, setSelecionado] = useState<string>();
  const [mobileDetalhe, setMobileDetalhe] = useState(false);
  const [operacao, setOperacao] = useState<OperacaoCaixa | "fechamento">();
  const [ocupado, setOcupado] = useState(false);
  const [confirmado, setConfirmado] = useState<{ caixaId: string; revisao: number; fechamento: FechamentoCaixa }>();
  const entradaPainel = useRef<HTMLDivElement>(null);
  const entradaLista = useRef<HTMLDivElement>(null);
  const cabecalho = useRef<HTMLHeadingElement>(null);
  const origem = useRef<HTMLElement | null>(null);
  const origemOperacao = useRef<HTMLElement | null>(null);
  const notify = useToast();

  const filial = filialNome ? `Filial ${filialNome}` : "Filial ativa";
  const params = new URLSearchParams(administrador ? { pagina: String(pagina), limite: String(LIMITE) } : { estado: "ABERTO" });
  if (administrador && filtro) params.set("estado", filtro);
  const lista = useConsultaCaixa(caixaUrl(filialId, "", params), consulta, listarCaixas);
  const dados = lista?.dados;
  const ativo = administrador
    ? selecionado ?? dados?.itens[0]?.id
    : undefined;
  const detalhe = useConsultaCaixa(ativo ? caixaUrl(filialId, `/${ativo}`) : null, consultaDetalhe, consultarCaixa);

  const acessoNegado = detalhe?.erro?.status === 403;
  const detalheIndisponivel = detalhe?.erro?.status !== undefined && [401, 403, 404].includes(detalhe.erro.status);
  const aguardandoHistorico = confirmado?.caixaId === ativo && detalhe?.dados?.estado !== "FECHADO";
  const recibo = aguardandoHistorico && !detalheIndisponivel && confirmado?.revisao === consultaDetalhe
    ? confirmado.fechamento : undefined;
  const caixa: CaixaDetalhe | undefined = aguardandoHistorico ? undefined : detalhe?.dados;
  const tituloErroDetalhe = acessoNegado ? "Você não tem acesso ao histórico deste caixa" : ERRO_DETALHE;

  useEffect(() => {
    if (lista?.erro) notify({ type: "error", title: ERRO_LISTAGEM });
  }, [lista, notify]);

  useEffect(() => {
    if (detalhe?.erro) notify({ type: "error", title: tituloErroDetalhe });
  }, [detalhe, notify, tituloErroDetalhe]);

  function trocarPagina(novaPagina: number) {
    if (novaPagina !== pagina) entradaLista.current?.focus();
    setPagina(novaPagina);
    setSelecionado(undefined);
    setMobileDetalhe(false);
  }

  function selecionar(id: string, alvo: HTMLElement) {
    origem.current = alvo;
    setSelecionado(id);
    setMobileDetalhe(true);
    requestAnimationFrame(() => entradaPainel.current?.focus());
  }

  function iniciarOperacao(tipo: OperacaoCaixa | "fechamento") {
    origemOperacao.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelecionado(ativo);
    setOperacao(tipo);
  }

  function voltar() {
    if (mobileDetalhe) {
      setMobileDetalhe(false);
      requestAnimationFrame(() => origem.current?.focus());
    }
  }

  function cancelarOperacao() {
    setOperacao(undefined);
    requestAnimationFrame(() => {
      const alvo = origemOperacao.current;
      if (alvo?.isConnected) alvo.focus();
      if (!alvo || document.activeElement !== alvo) cabecalho.current?.focus();
    });
  }

  function atualizarCaixas() {
    setConsulta(n => n + 1);
    setConsultaDetalhe(n => n + 1);
  }

  function finalizarOperacao(titulo: string) {
    setOperacao(undefined);
    atualizarCaixas();
    notify({ type: "success", title: titulo });
    requestAnimationFrame(() => {
      entradaPainel.current?.focus();
      if (document.activeElement !== entradaPainel.current) cabecalho.current?.focus();
    });
  }

  function concluirOperacao(id?: string) {
    if (operacao === "abertura") {
      setFiltro("");
      setPagina(1);
      setSelecionado(id);
      setMobileDetalhe(false);
    }
    finalizarOperacao(operacao === "abertura" ? "Caixa aberto" : operacao === "fundos" ? "Fundo registrado" : "Sangria registrada");
  }

  function concluirFechamento(fechamento: FechamentoCaixa) {
    if (!ativo) return;
    setConfirmado({ caixaId: ativo, revisao: consultaDetalhe + 1, fechamento });
    setMobileDetalhe(true);
    finalizarOperacao("Caixa fechado");
  }

  const listagem = <Card className={cn("min-w-0 overflow-hidden", (mobileDetalhe || operacao) && "hidden xl:block")}>
    <h2 className="sr-only">Listagem de caixas</h2>
    <div ref={entradaLista} tabIndex={-1} className="focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary-strong" aria-label="Resultados da listagem">
    {administrador && <div className="space-y-2 border-b border-line p-4">
      <label htmlFor="caixas-situacao" className="text-sm font-medium xl:hidden">Situação</label>
      <select id="caixas-situacao" className="min-h-11 w-full cursor-pointer rounded-control border border-line bg-surface px-3 text-sm focus-visible:ring-2 focus-visible:ring-primary-strong disabled:cursor-not-allowed xl:hidden"
        value={filtro} disabled={!!operacao} onChange={event => { setFiltro(event.target.value as Filtro); trocarPagina(1); }}>
        {filtros.map(item => <option key={item.valor} value={item.valor}>{item.label}</option>)}
      </select>
      <div className="hidden xl:block">
        <p className="mb-2 text-xs font-semibold text-muted">Situação</p>
        <div role="group" aria-label="Filtrar por situação" className="flex flex-wrap gap-2">
          {filtros.map(item => <Button key={item.valor} size="lg" variant={item.valor === filtro ? "primary" : "secondary"}
            aria-pressed={item.valor === filtro} disabled={!!operacao}
            onClick={() => { setFiltro(item.valor); trocarPagina(1); }}>{item.label}</Button>)}
        </div>
      </div>
    </div>}
    {!lista && <LoadingState message="Carregando caixas…" />}
    {lista?.erro && <div className="p-4"><ErrorState title={ERRO_LISTAGEM} onRetry={() => setConsulta(n => n + 1)} /></div>}
    {dados && <>
      {dados.itens.length === 0 ? <div className="p-4"><EmptyState title="Nenhum caixa encontrado"
        description={administrador ? "Não há caixas para a situação selecionada." : "Nenhum caixa aberto nesta filial."} /></div> :
        <ul aria-label="Caixas da filial" className="divide-y divide-line">
          {dados.itens.map(caixa => <li key={caixa.id} className={cn("p-4", ativo === caixa.id && "xl:bg-subtle")}>
            <RecordCardContent title={rotuloCaixa(caixa.id)} titleLabel="Caixa" fields={[
              { label: "Abertura", value: formatarDataCaixa(new Date(caixa.abertaEm)) },
              { label: "Situação", value: <SituacaoCaixa estado={caixa.estado} /> },
            ]} actions={administrador && <div className="inline-flex w-full xl:justify-end">
              <Button variant="secondary" className="min-h-11 w-full xl:w-auto" disabled={!!operacao}
                aria-label={`Consultar ${rotuloCaixa(caixa.id)}`} aria-controls="caixa-painel"
                aria-current={ativo === caixa.id ? "true" : undefined}
                onClick={event => selecionar(caixa.id, event.currentTarget)}>
                {ativo === caixa.id ? <><span className="xl:hidden">Consultar</span><span className="hidden xl:inline">Em consulta</span></> : "Consultar"}
              </Button>
            </div>} />
          </li>)}
        </ul>}
      {administrador && dados.total > 0 && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line p-4">
        <p className="text-xs text-muted" role="status">{dados.itens.length
          ? `${(pagina - 1) * dados.limite + 1}–${(pagina - 1) * dados.limite + dados.itens.length} de ${dados.total} caixas`
          : `${dados.total} caixas`}</p>
        <Pagination className="mx-0 w-auto">
          <PaginationContent>
            <PaginationItem><PaginationPrevious className="min-h-11" disabled={pagina === 1 || !!operacao} onClick={() => trocarPagina(pagina - 1)} /></PaginationItem>
            <PaginationItem><span className="px-1 text-xs">{pagina}</span></PaginationItem>
            <PaginationItem><PaginationNext className="min-h-11" disabled={pagina * dados.limite >= dados.total || !!operacao} onClick={() => trocarPagina(pagina + 1)} /></PaginationItem>
          </PaginationContent>
        </Pagination>
      </div>}
    </>}
    </div>
  </Card>;

  const painel = administrador && <div id="caixa-painel" ref={entradaPainel} tabIndex={-1}
    className={cn("min-w-0 space-y-4 focus:outline-2 focus:outline-primary-strong",
      (operacao || !mobileDetalhe) && "hidden xl:block", operacao === "abertura" && "xl:hidden")}>
    {mobileDetalhe && !operacao && <Button variant="secondary" className="min-h-11 xl:hidden" onClick={voltar}>Voltar à listagem</Button>}
    {!ativo && !operacao && <Card className="p-4"><EmptyState title="Consulte um caixa" description="Selecione um caixa da filial para ver os detalhes." /></Card>}
    {recibo && <ResultadoFechamento fechamento={recibo} />}
    {ativo && !detalhe && !caixa && <div className={operacao ? "hidden xl:block" : ""}><LoadingState message="Carregando detalhes do caixa…" /></div>}
    {ativo && detalhe && !caixa && <div className={operacao ? "hidden xl:block" : ""}>
      {acessoNegado ? <Card className="p-4 text-sm" role="alert">{tituloErroDetalhe}.</Card>
        : <ErrorState title={tituloErroDetalhe} onRetry={() => setConsultaDetalhe(n => n + 1)} />}
    </div>}
    {caixa && <div className={operacao ? "hidden xl:block" : ""}>
      <DetalheCaixa caixa={caixa} filial={filial} bloqueado={!!operacao} onOperacao={iniciarOperacao} />
    </div>}
  </div>;

  return <section className="space-y-6" aria-labelledby="caixas-title">
    <header>
      <PageTitle id="caixas-title" ref={cabecalho} tabIndex={-1}>{administrador ? "Caixas" : "Caixas disponíveis"}</PageTitle>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Consulte e gerencie os caixas da filial ativa.</p>
    </header>
    {administrador && <div className="flex flex-wrap gap-2">
      <Button size="lg" disabled={!!operacao || ocupado} onClick={() => iniciarOperacao("abertura")}>
        <Plus size={16} aria-hidden="true" />Abrir caixa
      </Button>
    </div>}
    <div className={cn("grid items-start gap-4", administrador && (operacao && operacao !== "abertura"
      ? "xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
      : "xl:grid-cols-[minmax(19rem,23rem)_minmax(0,1fr)]"))}>
      {(!operacao || operacao === "abertura") && listagem}
      {painel}
      {operacao === "fechamento" && ativo && <CaixaFechamento key={ativo} filialId={filialId} filialNome={filial}
        caixaId={ativo} onCancelar={cancelarOperacao} onSucesso={concluirFechamento}
        onConsultar={atualizarCaixas} />}
      {operacao && operacao !== "fechamento" && <CaixaOperacao operacao={operacao} filialId={filialId} filialNome={filial}
        caixaId={operacao === "abertura" ? undefined : ativo} saldo={detalhe?.dados?.saldoDinheiro}
        onAtualizarSaldo={() => setConsultaDetalhe(n => n + 1)} onCancelar={cancelarOperacao}
        onSucesso={concluirOperacao} onBusy={setOcupado} />}
    </div>
  </section>;
}
