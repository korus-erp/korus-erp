"use client";
import { gerarUuid } from "@/lib/uuid";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { BackLink } from "@/components/ui/back-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageTitle } from "@/components/ui/page-title";
import { ResponsiveRecordContent } from "@/components/ui/record-card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatMask } from "@/components/ui/masked-input-model";
import { MoneyInput } from "@/components/ui/money-input";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { formatarMoedaBRL, moedaParaDecimal } from "@/lib/moeda";
import { consultarOs, mensagemOs, OsRequestError, publicarProposta } from "../services/os-http";
import { formatarData, rotuloCustodia, rotuloMotivoEncerramento, rotuloProposta, situacaoTexto, taxaDiagnosticoAtiva, validarProposta, type Detalhe, type PropostaInput } from "../model/os";
import { OsAnexos } from "./os-anexos";
import { OsOperations } from "./os-operations";
import { OsDocumentoModal } from "./os-documento-modal";
import { documentoTexto, podeEmitirGarantia, type DocumentoTipo } from "../model/documentos";

type Draft = {
  tipo: "ORCAMENTO" | "PRECO_ACORDADO";
  diagnostico: string;
  condicoes: string;
  condicoesGarantia: string;
  valorTotal: string;
  terceirizacoes: { id: string; escopo: string; prestadorAcordado: string }[];
  itens: { descricao: string; quantidade: string; valorUnitario: string }[];
};
const initial: Draft = {
  tipo: "ORCAMENTO", diagnostico: "", condicoes: "", condicoesGarantia: "", valorTotal: "",
  terceirizacoes: [],
  itens: [{ descricao: "", quantidade: "1", valorUnitario: "" }],
};
const decimal = (value: string) => {
  const result = moedaParaDecimal(value);
  return result.estado === "valido" ? result.decimal : "";
};

function PropostaForm({ osId, filialId, taxa, servicosCobertos, onPublished, onLockChange, externalDisabled = false }: { osId: string; filialId: string; taxa?: string; servicosCobertos?: string; onPublished: () => Promise<void>; onLockChange: (locked: boolean) => void; externalDisabled?: boolean }) {
  const [draft, setDraft] = useState<Draft>(initial);
  const [incluirTaxa, setIncluirTaxa] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [prepared, setPrepared] = useState<PropostaInput | null>(null);
  const pending = useRef<PropostaInput | null>(null);
  const lock = useRef(false);

  useEffect(() => { onLockChange(busy || uncertain || confirmOpen || refreshRequired); return () => onLockChange(false); }, [busy, uncertain, confirmOpen, refreshRequired, onLockChange]);

  const payload = (): PropostaInput => ({
    chaveIdempotencia: gerarUuid(), tipo: draft.tipo, diagnostico: draft.diagnostico,
    ...(taxa && incluirTaxa && !servicosCobertos ? { incluirTaxaDiagnostico: true as const } : {}),
    ...(draft.terceirizacoes.length ? { terceirizacoes: draft.terceirizacoes.map(t => ({ ...t, prestadorAcordado: t.prestadorAcordado.trim() || null })) } : {}),
    ...(draft.condicoes.trim() ? { condicoes: draft.condicoes } : {}),
    ...(draft.condicoesGarantia.trim() ? { condicoesGarantia: draft.condicoesGarantia } : {}),
    ...(draft.tipo === "ORCAMENTO"
      ? { itens: draft.itens.map(i => ({ descricao: i.descricao, quantidade: Number(i.quantidade), valorUnitario: servicosCobertos ? "0.00" : decimal(i.valorUnitario) })) }
      : { valorTotal: decimal(draft.valorTotal) }),
  });

  const review = (event: FormEvent) => {
    event.preventDefault();
    if (lock.current || refreshRequired) return;
    const command = pending.current ?? payload();
    const validation = validarProposta(command);
    if (validation) { setError(validation); return; }
    setError(null);
    setPrepared(command);
    setConfirmOpen(true);
  };

  const publish = async () => {
    const command = pending.current ?? prepared;
    if (!command || lock.current) return;
    pending.current = command;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      await publicarProposta(filialId, osId, command);
      pending.current = null;
      setUncertain(false);
      setRefreshRequired(true);
      setConfirmOpen(false);
      try {
        await onPublished();
        setRefreshRequired(false);
      } catch {
        setError("Proposta publicada, mas não foi possível atualizar a ordem de serviço. Atualize os dados antes de continuar.");
      }
    } catch (reason) {
      setError(mensagemOs(reason));
      const retry = reason instanceof OsRequestError && (reason.kind === "unavailable" || reason.kind === "unexpected");
      setUncertain(retry);
      if (!retry) pending.current = null;
      setConfirmOpen(false);
    } finally { lock.current = false; setBusy(false); }
  };

  const refreshPublished = async () => {
    if (lock.current || !refreshRequired) return;
    lock.current = true;
    setBusy(true);
    try {
      await onPublished();
      setRefreshRequired(false);
      setError(null);
    } catch {
      setError("Proposta publicada, mas ainda não foi possível atualizar a ordem de serviço. Tente novamente sem reenviar a proposta.");
    } finally { lock.current = false; setBusy(false); }
  };

  const disabled = busy || uncertain || refreshRequired || externalDisabled;
  const previewValue = prepared?.tipo === "PRECO_ACORDADO" && prepared.valorTotal
    ? formatarMoedaBRL(prepared.valorTotal)
    : null;

  return <Card className="space-y-3 p-4 sm:p-5">
    <div><h2 className="text-lg font-semibold">Diagnóstico e proposta</h2><p className="text-sm text-muted">Cada publicação exige decisão explícita do cliente. Uma nova versão substitui a anterior e bloqueia a execução até nova autorização.</p></div>
    <form onSubmit={review} className="space-y-4" aria-busy={busy}>
      <label className="block text-sm font-medium">Tipo de proposta
        <select className="min-h-10 w-full rounded-control border border-line bg-surface px-3 focus-visible:ring-2 focus-visible:ring-primary-strong" value={draft.tipo} disabled={disabled || !!servicosCobertos} onChange={e => setDraft(d => ({ ...d, tipo: e.target.value as Draft["tipo"] }))}>
          <option value="ORCAMENTO">Orçamento discriminado</option><option value="PRECO_ACORDADO">Preço acordado</option>
        </select>
      </label>
      {servicosCobertos && <p>Serviços cobertos pela garantia: {servicosCobertos}. Discrimine esses serviços na proposta de valor zero.</p>}
      {!servicosCobertos && taxa && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={incluirTaxa} disabled={disabled} onChange={event => setIncluirTaxa(event.target.checked)} />Incluir taxa de diagnóstico autorizada de {formatarMoedaBRL(taxa)}, cobrável somente na recusa</label>}
      <label className="block text-sm font-medium">Diagnóstico<Textarea value={draft.diagnostico} onChange={e => setDraft(d => ({ ...d, diagnostico: e.target.value }))} maxLength={2000} disabled={disabled} /></label>
      {draft.tipo === "ORCAMENTO" ? <div className="space-y-3">
        <h3 className="font-semibold">Itens do orçamento</h3>
        {draft.itens.map((item, index) => <div key={index} className="grid gap-3 rounded-control border border-line p-3 md:grid-cols-[2fr_1fr_1fr_auto]">
          <label className="text-sm font-medium">Descrição<Input value={item.descricao} maxLength={500} disabled={disabled} onChange={e => setDraft(d => ({ ...d, itens: d.itens.map((i, n) => n === index ? { ...i, descricao: e.target.value } : i) }))} /></label>
          <label className="text-sm font-medium">Quantidade<Input type="number" min="1" step="1" value={item.quantidade} disabled={disabled} onChange={e => setDraft(d => ({ ...d, itens: d.itens.map((i, n) => n === index ? { ...i, quantidade: e.target.value } : i) }))} /></label>
          <label className="text-sm font-medium">Valor unitário<MoneyInput placeholder="R$ 0,00" value={item.valorUnitario} disabled={disabled || !!servicosCobertos} onChange={value => setDraft(d => ({ ...d, itens: d.itens.map((i, n) => n === index ? { ...i, valorUnitario: value } : i) }))} /></label>
          <Button variant="secondary" className="self-end" disabled={disabled || draft.itens.length === 1} onClick={() => setDraft(d => ({ ...d, itens: d.itens.filter((_, n) => n !== index) }))}>Remover</Button>
        </div>)}
        <Button variant="secondary" disabled={disabled || draft.itens.length >= 100} onClick={() => setDraft(d => ({ ...d, itens: [...d.itens, { descricao: "", quantidade: "1", valorUnitario: "" }] }))}>Adicionar item</Button>
        <p className="text-sm text-muted">O total será calculado automaticamente.</p>
      </div> : <label className="block text-sm font-medium">Valor total acordado<MoneyInput placeholder="R$ 0,00" value={draft.valorTotal} disabled={disabled} onChange={value => setDraft(d => ({ ...d, valorTotal: value }))} /></label>}
      <div className="grid gap-4 md:grid-cols-2">
        <label className="text-sm font-medium">Condições (opcional)<Textarea value={draft.condicoes} maxLength={2000} disabled={disabled} onChange={e => setDraft(d => ({ ...d, condicoes: e.target.value }))} /></label>
        <label className="text-sm font-medium">Condições de garantia (opcional)<Textarea value={draft.condicoesGarantia} maxLength={1000} disabled={disabled} onChange={e => setDraft(d => ({ ...d, condicoesGarantia: e.target.value }))} /></label>
      </div>
      <div className="space-y-3"><h3 className="font-semibold">Serviços terceirizados da proposta</h3>
        {draft.terceirizacoes.map((t, index) => <div key={t.id} className="space-y-3 rounded-control border border-line p-3">
          <label className="block text-sm font-medium">Escopo externo {index + 1}<Textarea required disabled={disabled} maxLength={2000} value={t.escopo} onChange={e => setDraft(d => ({ ...d, terceirizacoes: d.terceirizacoes.map(item => item.id === t.id ? { ...item, escopo: e.target.value } : item) }))} /></label>
          <label className="block text-sm font-medium">Prestador acordado {index + 1} (opcional)<Input disabled={disabled} maxLength={500} value={t.prestadorAcordado} onChange={e => setDraft(d => ({ ...d, terceirizacoes: d.terceirizacoes.map(item => item.id === t.id ? { ...item, prestadorAcordado: e.target.value } : item) }))} /></label>
          <Button variant="secondary" disabled={disabled} onClick={() => setDraft(d => ({ ...d, terceirizacoes: d.terceirizacoes.filter(item => item.id !== t.id) }))}>Remover escopo {index + 1}</Button>
        </div>)}
        <Button variant="secondary" disabled={disabled || draft.terceirizacoes.length >= 100} onClick={() => setDraft(d => ({ ...d, terceirizacoes: [...d.terceirizacoes, { id: gerarUuid(), escopo: "", prestadorAcordado: "" }] }))}>Adicionar escopo externo</Button>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {uncertain && <p role="status" className="text-sm text-warning">Resultado não confirmado. Reenvie a mesma proposta para verificar antes de iniciar outra tentativa.</p>}
      {refreshRequired ? <Button type="button" loading={busy} onClick={() => void refreshPublished()}>Atualizar ordem de serviço</Button> : <Button type="submit" loading={busy} disabled={externalDisabled}>{uncertain ? "Revisar a mesma proposta" : "Revisar publicação"}</Button>}
    </form>
    <Dialog open={confirmOpen} onOpenChange={open => { if (!busy) { setConfirmOpen(open); if (!open) setPrepared(null); } }}>
      <DialogContent onEscapeKeyDown={event => { if (busy) event.preventDefault(); }} onPointerDownOutside={event => { if (busy) event.preventDefault(); }}>
        <DialogHeader><DialogTitle>Confirmar publicação da proposta</DialogTitle><DialogDescription>A proposta será registrada para esta OS e aguardará a decisão do cliente.</DialogDescription></DialogHeader>
        <DialogBody className="space-y-2 break-words text-sm">{prepared?.terceirizacoes?.map(t => <p key={t.id}>Escopo externo: {t.escopo} · Prestador acordado: {t.prestadorAcordado ?? "Não definido"}</p>)}<p><strong>Tipo:</strong> {prepared?.tipo === "ORCAMENTO" ? "Orçamento discriminado" : "Preço acordado"}</p><p><strong>Valor:</strong> {previewValue ?? "Total calculado automaticamente a partir dos itens"}</p></DialogBody>
        <DialogFooter><Button variant="secondary" disabled={busy} onClick={() => setConfirmOpen(false)}>Cancelar</Button><Button loading={busy} onClick={publish}>Confirmar publicação</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </Card>;
}

export function OsDetailScreen({ anexosHabilitados=false, osId, filialId, administrador, usuarioId = "", backQuery = "", empresaNomeFantasia = null, filiaisAtivas = [] }: { anexosHabilitados?:boolean; osId: string; filialId: string | null; administrador: boolean; usuarioId?: string; backQuery?: string; empresaNomeFantasia?: string | null; filiaisAtivas?: readonly { id: string; nome: string }[] }) {
  const [data, setData] = useState<Detalhe | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [operationsLocked, setOperationsLocked] = useState(false);
  const [proposalLocked, setProposalLocked] = useState(false);
  const [newProposal, setNewProposal] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [documentoAberto, setDocumentoAberto] = useState<DocumentoTipo | null>(null);
  const reload = async () => {
    try {
      const value = await consultarOs(filialId, osId);
      setData(value); setError(null); setNotice("Proposta publicada. Ordem de serviço atualizada com sucesso."); setNewProposal(false);
    } catch (reason) {
      if (reason instanceof OsRequestError && ["unauthenticated", "forbidden", "not-found"].includes(reason.kind)) {
        setData(null);
        setError(mensagemOs(reason));
        setNotice("Proposta publicada. Atualize a ordem de serviço antes de continuar.");
        setNewProposal(false);
      }
      throw reason;
    }
  };
  useEffect(() => {
    const controller = new AbortController();
    consultarOs(filialId, osId, fetch, controller.signal).then(value => { if (!controller.signal.aborted) { setData(value); setError(null); setRefreshing(false); if (retry > 0) setNotice("Ordem de serviço atualizada com sucesso."); } }, reason => {
      if (!controller.signal.aborted) {
        if (reason instanceof OsRequestError && ["unauthenticated", "forbidden", "not-found"].includes(reason.kind)) setData(null);
        setError(mensagemOs(reason)); setRefreshing(false);
      }
    });
    return () => controller.abort();
  }, [filialId, osId, retry]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const backParams = new URLSearchParams(backQuery);
  if (filialId) backParams.set("filialId", filialId); else backParams.delete("filialId");
  const back = `/app/ordens-servico${backParams.toString() ? `?${backParams}` : ""}`;
  const custodiaAtual = data?.custodia.at(-1);
  const proposta = data?.propostaVigente;
  const inconsistente = proposta?.situacao === "AGUARDANDO_DECISAO" && data?.situacao !== "AGUARDANDO_DECISAO";
  const refreshDetail = () => {
    if (refreshing || operationsLocked || proposalLocked) return;
    setRefreshing(true); setNotice(null); setRetry(value => value + 1);
  };

  return <main className="space-y-4">
    <BackLink href={back} label="Voltar às ordens de serviço" />
    <div><PageTitle>Ordem de serviço</PageTitle><p className="mt-2 max-w-2xl break-all text-sm leading-6 text-muted">{osId}</p></div>
    <Button variant="secondary" disabled={refreshing || operationsLocked || proposalLocked} onClick={refreshDetail}>Atualizar detalhe</Button>
    {notice && <p role="status" className="text-sm text-success">{notice}</p>}
    {error && <ErrorState title={error === mensagemOs(new OsRequestError("forbidden")) ? "Acesso negado" : "Falha ao consultar OS"} description={error} onRetry={refreshDetail} />}
    {!data ? (!error && <LoadingState message="Carregando detalhe da OS" />) : <>
      {inconsistente && <p role="alert" className="rounded-control border border-danger p-3 text-sm text-danger">Os dados da ordem de serviço parecem desatualizados. Atualize a consulta e informe o suporte se persistir.</p>}
      <Card className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-[1.2fr_1fr_1fr]">
        <div><p className="text-xs font-semibold uppercase tracking-wide text-muted">Situação da OS</p><Badge className="mt-1">{situacaoTexto[data.situacao]}</Badge>{data.motivoEncerramento && <p className="mt-1 text-xs">{rotuloMotivoEncerramento(data.motivoEncerramento)}</p>}<p className="mt-2 text-xs text-muted">Aberta em {formatarData(data.criadaEm)}</p></div>
        <div><p className="text-xs font-semibold uppercase tracking-wide text-muted">Custódia</p><p className="mt-1 font-medium">{custodiaAtual ? rotuloCustodia(custodiaAtual.tipo) : "Sem evento registrado"}</p>{custodiaAtual && <p className="text-xs text-muted">{formatarData(custodiaAtual.ocorridoEm)}</p>}</div>
        <div><p className="text-xs font-semibold uppercase tracking-wide text-muted">Proposta vigente</p><p className="mt-1 text-lg font-semibold">{proposta ? formatarMoedaBRL(proposta.valorTotal) : "Não publicada"}</p>{proposta && <><p className="text-xs text-muted">Versão {proposta.numeroVersao} · {rotuloProposta(proposta.situacao)}</p>{(proposta.situacao === "AUTORIZADA" || proposta.situacao === "RECUSADA") && <p className="mt-1 text-sm font-medium">Decisão da versão {proposta.numeroVersao}: {rotuloProposta(proposta.situacao)}</p>}</>}</div>
        <div className="border-t border-line pt-3 sm:col-span-2 lg:col-span-3 lg:grid lg:grid-cols-2 lg:gap-4"><p><strong>Cliente:</strong> {data.cliente.nome} · CPF {formatMask(data.cliente.cpf, "cpf")} · {formatMask(data.cliente.telefone, "phone")}</p><p><strong>Aparelho:</strong> {[data.aparelho.marca, data.aparelho.modelo, data.aparelho.cor].filter(Boolean).join(" · ") || "Identificador registrado"}</p></div>
      </Card>
      <Card className="space-y-3 p-4">
        <div><h2 className="text-lg font-semibold">Documentos</h2><p className="text-sm text-muted">Comprovantes não fiscais para consulta e impressão.</p></div>
        <div className="flex flex-wrap items-center gap-3">
          {(["recebimento", "evolucao"] as const).map((tipo) => <Button key={tipo} variant="secondary" onClick={() => setDocumentoAberto(tipo)}>{documentoTexto[tipo]}</Button>)}
          {podeEmitirGarantia(data) ? <Button variant="secondary" onClick={() => setDocumentoAberto("garantia")}>{documentoTexto.garantia}</Button> : <p className="text-sm text-muted">O recibo de garantia fica disponível após a retirada com reparo realizado.</p>}
        </div>
      </Card>
      <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-4">
          <Card className="space-y-3 p-4"><h2 className="text-lg font-semibold">Diagnóstico e proposta</h2>{proposta ? <><p>{proposta.diagnostico}</p>{proposta.itens.length > 0 && <ul className="divide-y divide-line">{proposta.itens.map((i, n) => <li key={n} className="xl:flex xl:flex-wrap xl:justify-between xl:gap-2 xl:py-2 text-sm"><ResponsiveRecordContent title={i.descricao} fields={[{ label: "Quantidade", value: i.quantidade }, { label: "Valor unitário", value: formatarMoedaBRL(i.valorUnitario) }]} desktop={<><span>{i.descricao} · {i.quantidade} × {formatarMoedaBRL(i.valorUnitario)}</span></>} /></li>)}</ul>}<p className="font-semibold">Total: {formatarMoedaBRL(proposta.valorTotal)}</p>{proposta.condicoes && <p className="text-sm">Condições: {proposta.condicoes}</p>}{proposta.condicoesGarantia && <p className="text-sm">Garantia: {proposta.condicoesGarantia}</p>}{proposta.terceirizacoes?.map(t => <p key={t.id} className="break-words text-sm">Escopo externo: {t.escopo} · Prestador acordado: {t.prestadorAcordado ?? "Não definido"}</p>)}</> : <p className="text-sm text-muted">Nenhuma proposta registrada.</p>}</Card>
          <Card className="space-y-3 p-4"><h2 className="text-lg font-semibold">Entrada do aparelho</h2><p><strong>Defeito relatado:</strong> {data.defeitoRelatado}</p>{data.aparelho.identificadores.map((i, n) => <p key={n} className="text-sm">{i.tipo}: {i.valor}</p>)}<h3 className="font-semibold">Checklist registrado</h3><ul className="divide-y divide-line">{data.checklist.map((i, n) => <li key={n} className="xl:py-2 text-sm"><ResponsiveRecordContent title={i.item} fields={[{ label: "Condição", value: i.condicao }, ...(i.observacao ? [{ label: "Observação", value: i.observacao, fullWidth: true }] : [])]} desktop={<><strong>{i.item}</strong>: {i.condicao}{i.observacao && <span> · {i.observacao}</span>}</>} /></li>)}</ul></Card>
        </div>
        <div className="space-y-4">
          <Card className="p-4"><h2 className="text-lg font-semibold">Custódia</h2>{data.custodia.length ? <ol className="mt-2 divide-y divide-line">{data.custodia.map((c, n) => <li key={n} className="xl:py-2 text-sm"><ResponsiveRecordContent title={rotuloCustodia(c.tipo)} fields={[{ label: "Data e hora", value: formatarData(c.ocorridoEm) }, ...(c.observacao ? [{ label: "Observação", value: c.observacao, fullWidth: true }] : [])]} desktop={<><strong>{rotuloCustodia(c.tipo)}</strong><span className="block text-xs text-muted">{formatarData(c.ocorridoEm)}</span>{c.observacao && <span>{c.observacao}</span>}</>} /></li>)}</ol> : <EmptyState title="Sem eventos de custódia" description="Nenhum evento registrado." />}</Card>
          <Card className="p-4"><h2 className="text-lg font-semibold">Histórico de propostas</h2>{data.propostas.length ? <ol className="mt-2 divide-y divide-line">{data.propostas.map(p => <li key={p.id} className="xl:py-2 text-sm"><ResponsiveRecordContent title={<>Versão {p.numeroVersao} · {p.tipo === "ORCAMENTO" ? "Orçamento" : "Preço acordado"}</>} fields={[{ label: "Situação", value: rotuloProposta(p.situacao) }, { label: "Total", value: formatarMoedaBRL(p.valorTotal) }, { label: "Data e hora", value: formatarData(p.criadaEm) }]} desktop={<><strong>Versão {p.numeroVersao} · {p.tipo === "ORCAMENTO" ? "Orçamento" : "Preço acordado"}</strong><span className="block text-muted">{rotuloProposta(p.situacao)} · {formatarMoedaBRL(p.valorTotal)} · {formatarData(p.criadaEm)}</span></>} /></li>)}</ol> : <p className="mt-2 text-sm text-muted">Nenhuma proposta registrada.</p>}</Card>
        </div>
      </div>
      <Card className="space-y-3 p-4"><div><h2 className="text-lg font-semibold">Recibo lógico evolutivo</h2><p className="text-sm text-muted">Registro não fiscal. O histórico completo fica no comprovante de evolução.</p></div><Button variant="secondary" onClick={() => setDocumentoAberto("evolucao")}>Abrir comprovante de evolução</Button>{data.recibos.length ? <ol className="divide-y divide-line rounded-control border border-line">{data.recibos.map(r => <li key={r.versao} className="px-3 xl:py-2 text-sm"><ResponsiveRecordContent title={<>Versão {r.versao}</>} fields={[{ label: "Data e hora", value: formatarData(r.geradoEm) }]} desktop={<><strong>Versão {r.versao}</strong><span className="block text-xs text-muted">{formatarData(r.geradoEm)}</span></>} /></li>)}</ol> : <p className="text-sm text-muted">Nenhuma versão registrada.</p>}</Card>
      {filialId && anexosHabilitados && <OsAnexos osId={osId} filialId={filialId} encerrada={data.situacao === "ENCERRADA"} administrador={administrador}/>}
      {filialId ? <OsOperations data={data} filialId={filialId} administrador={administrador} usuarioId={usuarioId} externalDisabled={proposalLocked || refreshing || !!error} onLockChange={setOperationsLocked} onRefresh={async () => { const value = await consultarOs(filialId, osId); setData(value); }} /> : <p>Consolidado somente para leitura. Selecione a filial da OS para operar.</p>}
      {filialId && ["AGUARDANDO_DECISAO", "AUTORIZADA", "EM_EXECUCAO"].includes(data.situacao) && !newProposal && <Button variant="secondary" disabled={operationsLocked || proposalLocked || refreshing || !!error} onClick={() => setNewProposal(true)}>Preparar nova versão da proposta</Button>}
      {filialId && (!data.retornoGarantia || data.retornoGarantia.decisao) && ((data.propostas.length === 0 && ["RECEBIDA", "EM_DIAGNOSTICO"].includes(data.situacao)) || newProposal) && <PropostaForm osId={osId} filialId={filialId} taxa={taxaDiagnosticoAtiva(data.eventosFinanceiros) === "0.00" ? undefined : taxaDiagnosticoAtiva(data.eventosFinanceiros) ?? undefined} servicosCobertos={data.retornoGarantia?.decisao?.servicosCobertos ?? undefined} onPublished={reload} onLockChange={setProposalLocked} externalDisabled={operationsLocked || refreshing || !!error} />}
    </>}
    <OsDocumentoModal osId={osId} documento={documentoAberto} onClose={() => setDocumentoAberto(null)} filialIdSessao={administrador ? null : filialId} empresaNomeFantasia={empresaNomeFantasia} filiaisAtivas={filiaisAtivas} />
  </main>;
}
