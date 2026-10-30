"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MaskedInput, formatMask } from "@/components/ui/masked-input";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { AdministradoresSection } from "@/features/super-admin/administradores/components/administradores-section";
import { companyPatch, normalizeCnpj, type EmpresaFields } from "../model/empresa-cadastro";
import type { EmpresaListItem } from "../model/empresa-list-item";
import { createLatestRequest } from "../model/latest-request";
import { normalizeStatusJustification } from "../model/status-change";
import { empresasService } from "../services";
import { EmpresasRequestError } from "../services/http-empresas-service";

const dateFormatter = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });

export function EmpresaDetailScreen({ id, editing = false, returnHref = "/admin/empresas" }: {
  id: string; editing?: boolean; returnHref?: string;
}) {
  const notify = useToast();
  const router = useRouter();
  const [details, setDetails] = useState<EmpresaListItem | null>(null);
  const [form, setForm] = useState<EmpresaFields>({ razaoSocial: "", nomeFantasia: "", cnpj: "" });
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [edited, setEdited] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);
  const [statusReason, setStatusReason] = useState("");
  const [statusTouched, setStatusTouched] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useFeedbackState<string | null>(null, "error");
  const [statusFeedback, setStatusFeedback] = useFeedbackState<string | null>(null, "success");
  const lock = useRef(false);
  const statusLock = useRef(false);
  const latest = useRef(createLatestRequest());
  const detailHref = `/admin/empresas/${id}?retorno=${encodeURIComponent(returnHref)}`;
  const editHref = `/admin/empresas/${id}/editar?retorno=${encodeURIComponent(returnHref)}`;
  const hasEdits = Boolean(details && (form.razaoSocial !== details.razaoSocial ||
    form.nomeFantasia !== details.nomeFantasia || form.cnpj !== details.cnpj));

  function requestEditCancel() {
    if (lock.current) return;
    if (hasEdits) setDiscardOpen(true);
    else router.push(detailHref);
  }

  useEffect(() => {
    if (editing) return;
    const timer = window.setTimeout(() => {
      try {
        if (window.sessionStorage.getItem("korus:empresa-editada") === id) {
          window.sessionStorage.removeItem("korus:empresa-editada");
          setEdited(true);
        }
      } catch { /* Detalhe permanece utilizável sem armazenamento de sessão. */ }
    });
    return () => window.clearTimeout(timer);
  }, [editing, id]);

  useEffect(() => {
    const controller = new AbortController();
    const gate = latest.current;
    const current = gate.begin();
    empresasService.get(id, controller.signal).then((data) => {
      if (!current()) return;
      setDetails(data);
      setForm({ razaoSocial: data.razaoSocial, nomeFantasia: data.nomeFantasia, cnpj: data.cnpj });
      setLoading(false);
    }, (cause: unknown) => {
      if (!current()) return;
      if (cause instanceof EmpresasRequestError && cause.kind === "unauthenticated") router.replace("/login");
      else if (cause instanceof EmpresasRequestError && cause.kind === "not-found") setNotFound(true);
      else setError(cause instanceof EmpresasRequestError && cause.kind === "forbidden" ? "Acesso negado." : "Não foi possível carregar a empresa.");
      setLoading(false);
    });
    return () => { gate.invalidate(); controller.abort(); };
  }, [id, retry, router]);

  function change(key: keyof EmpresaFields, value: string) {
    setForm((old) => ({ ...old, [key]: value }));
  }

  async function confirmStatus() {
    const reason = normalizeStatusJustification(statusReason);
    if (!details || !reason || statusLock.current) { setStatusTouched(true); return; }
    statusLock.current = true; setStatusBusy(true); setStatusError(null);
    try {
      const action = details.status === "ATIVA" ? "bloquear" : "desbloquear";
      const updated = await empresasService.changeStatus(id, action, reason);
      setDetails(updated);
      setStatusFeedback(`Empresa ${details.nomeFantasia} ${action === "bloquear" ? "bloqueada" : "desbloqueada"} com sucesso.`);
      setChangingStatus(false); setStatusReason(""); setStatusTouched(false);
    } catch (cause) {
      if (cause instanceof EmpresasRequestError && cause.kind === "unauthenticated") { notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar esta operação." }); router.replace("/login"); }
      else setStatusError(cause instanceof EmpresasRequestError && cause.kind === "conflict"
        ? "O estado da empresa pode ter mudado. Atualize os dados antes de tentar novamente."
        : cause instanceof EmpresasRequestError && cause.kind === "forbidden" ? "Seu perfil não permite esta operação."
          : cause instanceof EmpresasRequestError && cause.kind === "not-found" ? "Empresa não encontrada. Atualize a lista."
            : "Não foi possível alterar o status. Tente novamente.");
    } finally { statusLock.current = false; setStatusBusy(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || !details) return;
    setTouched(true);
    const invalid = !form.razaoSocial.trim() ? "empresa-razao" : !form.nomeFantasia.trim() ? "empresa-fantasia" : !normalizeCnpj(form.cnpj) ? "empresa-cnpj" : null;
    if (invalid) { notify({ type: "warning", title: "Revise os dados", message: "Confira os campos destacados." }); document.getElementById(invalid)?.focus(); return; }
    const patch = companyPatch(details, form);
    if (!patch) { setError("Confira os dados informados."); return; }
    if (Object.keys(patch).length === 0) { router.push(detailHref); return; }
    lock.current = true; setBusy(true); setError(null);
    try {
      await empresasService.edit(id, patch);
      notify({ type: "success", title: "Cadastro atualizado", message: "Os dados da empresa foram salvos." });
      try { window.sessionStorage.setItem("korus:empresa-editada", id); } catch { /* Navegação continua. */ }
      router.push(detailHref);
    } catch (cause) {
      if (cause instanceof EmpresasRequestError && cause.kind === "unauthenticated") { notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar esta operação." }); router.replace("/login"); }
      else { notify({ type: "error", title: "Não foi possível salvar", message: "Confira o erro no formulário. Os dados foram mantidos." }); setError(cause instanceof EmpresasRequestError && cause.kind === "conflict" ? "CNPJ já cadastrado ou incompatível com os CNPJs das filiais existentes."
        : cause instanceof EmpresasRequestError && cause.kind === "invalid-request" ? "Confira os campos informados."
          : cause instanceof EmpresasRequestError && cause.kind === "forbidden" ? "Seu perfil não permite esta operação."
            : cause instanceof EmpresasRequestError && cause.kind === "not-found" ? "Empresa não encontrada. Atualize a lista."
              : "Não foi possível salvar. Os dados foram mantidos para nova tentativa."); }
    } finally { lock.current = false; setBusy(false); }
  }

  return <div className="space-y-6">
    <header>
      <Link href={editing ? detailHref : returnHref} onClick={editing ? (event) => { event.preventDefault(); requestEditCancel(); } : undefined} className="text-sm font-medium text-muted underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">Empresas / {editing ? "Editar cadastro" : details?.nomeFantasia ?? "Detalhe"}</Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-bold text-ink sm:text-[2rem]" aria-label={editing ? "Editar empresa" : "Detalhes da empresa"}>{editing ? "Editar empresa" : details?.nomeFantasia ?? "Detalhes da empresa"}</h1><p className="mt-1 text-sm text-muted">{editing ? "Atualize a identidade cadastral da empresa" : details?.razaoSocial}</p></div>
        {details && !editing && <div className="flex flex-wrap items-center gap-2"><Badge tone={details.status === "ATIVA" ? "success" : "danger"}>{details.status === "ATIVA" ? "Ativa" : "Bloqueada"}</Badge><Link href={editHref} className="inline-flex min-h-10 cursor-pointer items-center rounded-control border border-line bg-surface px-4 text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-primary">Editar cadastro</Link><Button variant="secondary" onClick={() => { setChangingStatus(true); setStatusReason(""); setStatusError(null); setStatusTouched(false); }}>{details.status === "ATIVA" ? "Bloquear empresa" : "Desbloquear empresa"}</Button></div>}</div>
    </header>
    {loading && <LoadingState message="Carregando empresa…" />}
    {notFound && <p role="alert" className="text-sm text-danger">Empresa não encontrada. Atualize a lista.</p>}
    {!loading && !notFound && !details && <ErrorState title="Não foi possível carregar a empresa" description={error ?? "Tente novamente."} onRetry={() => { setError(null); setLoading(true); setRetry((value) => value + 1); }} />}
    {edited && !editing && <p role="status" className="rounded-control border border-success bg-success-soft px-4 py-3 text-sm text-ink">Cadastro da empresa atualizado com sucesso.</p>}
    {statusFeedback && <p role="status" className="rounded-control border border-success bg-success-soft px-4 py-3 text-sm text-ink">{statusFeedback}</p>}
    {details && !editing && <>
      <Card className="p-5 sm:p-6"><h2 className="text-xl font-semibold text-ink">Resumo da empresa</h2><dl className="mt-6 grid gap-5 text-sm sm:grid-cols-2 lg:grid-cols-3"><div><dt className="text-muted">Razão social</dt><dd className="mt-1 font-semibold">{details.razaoSocial}</dd></div><div><dt className="text-muted">Nome fantasia</dt><dd className="mt-1 font-semibold">{details.nomeFantasia}</dd></div><div><dt className="text-muted">CNPJ</dt><dd className="mt-1 font-semibold">{formatMask(details.cnpj, "cnpj")}</dd></div><div><dt className="text-muted">Status</dt><dd className="mt-1 font-semibold">{details.status === "ATIVA" ? "Ativa" : "Bloqueada"}</dd></div><div><dt className="text-muted">Data de cadastro</dt><dd className="mt-1 font-semibold">{dateFormatter.format(new Date(details.createdAt))}</dd></div><div><dt className="text-muted">Última atualização</dt><dd className="mt-1 font-semibold">{dateFormatter.format(new Date(details.updatedAt))}</dd></div></dl></Card>
      <Card className="p-5 sm:p-6"><h2 className="text-xl font-semibold text-ink">Filiais</h2><p className="mt-4 text-sm text-muted">Indicadores de filiais indisponíveis no momento.</p></Card>
      <AdministradoresSection empresa={details} returnHref={returnHref} />
    </>}
    {details && editing && <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,26rem)] lg:items-start"><Card className="p-5 sm:p-6">
      <h2 className="text-xl font-semibold">Dados da empresa</h2>
      <form noValidate aria-busy={busy || undefined} onSubmit={(event) => void submit(event)} className="mt-6 space-y-5">
        <div className="space-y-2"><Label htmlFor="empresa-razao">Razão social</Label><Input id="empresa-razao" value={form.razaoSocial} onChange={(event) => change("razaoSocial", event.target.value)} required aria-invalid={touched && !form.razaoSocial.trim() || undefined} aria-describedby={touched && !form.razaoSocial.trim() ? "empresa-razao-error" : undefined} />{touched && !form.razaoSocial.trim() && <p id="empresa-razao-error" role="alert" className="text-sm text-danger">Informe a razão social.</p>}</div>
        <div className="space-y-2"><Label htmlFor="empresa-fantasia">Nome fantasia</Label><Input id="empresa-fantasia" value={form.nomeFantasia} onChange={(event) => change("nomeFantasia", event.target.value)} required aria-invalid={touched && !form.nomeFantasia.trim() || undefined} aria-describedby={touched && !form.nomeFantasia.trim() ? "empresa-fantasia-error" : undefined} />{touched && !form.nomeFantasia.trim() && <p id="empresa-fantasia-error" role="alert" className="text-sm text-danger">Informe o nome fantasia.</p>}</div>
        <div className="space-y-2"><Label htmlFor="empresa-cnpj">CNPJ</Label><MaskedInput id="empresa-cnpj" mask="cnpj" value={form.cnpj} onChange={(value) => change("cnpj", value)} required aria-invalid={touched && !normalizeCnpj(form.cnpj) || undefined} aria-describedby={touched && !normalizeCnpj(form.cnpj) ? "empresa-cnpj-error" : undefined} />{touched && !normalizeCnpj(form.cnpj) && <p id="empresa-cnpj-error" role="alert" className="text-sm text-danger">Informe um CNPJ válido.</p>}</div>
        <div className="space-y-2"><p className="text-sm font-medium">Status da empresa</p><Badge tone={details.status === "ATIVA" ? "success" : "danger"}>{details.status === "ATIVA" ? "Ativa" : "Bloqueada"}</Badge><p className="text-xs text-muted">O status não é alterado nesta edição.</p></div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <div className="flex flex-wrap justify-between gap-3 border-t border-line pt-5"><Button type="button" variant="secondary" disabled={busy} onClick={requestEditCancel}>Cancelar</Button><Button type="submit" loading={busy} disabled={!hasEdits}>Salvar alterações</Button></div>
      </form>
    </Card><Card className="p-5 sm:p-6"><h2 className="text-xl font-semibold">Identidade cadastral</h2><dl className="mt-5 space-y-4 text-sm"><div><dt className="text-muted">Nome atual</dt><dd className="mt-1 font-semibold">{details.nomeFantasia}</dd></div><div><dt className="text-muted">Última atualização</dt><dd className="mt-1 font-semibold">{dateFormatter.format(new Date(details.updatedAt))}</dd></div></dl><p className="mt-5 rounded-control border border-success/20 bg-success-soft p-3 text-sm text-success">As alterações atualizam o cadastro da empresa. O acesso dos usuários e o estado das filiais não são modificados nesta edição.</p></Card></div>}
    <Dialog open={discardOpen} onOpenChange={setDiscardOpen}><DialogContent><DialogHeader><DialogTitle>Descartar alterações?</DialogTitle><DialogDescription>As alterações não salvas no cadastro da empresa serão perdidas.</DialogDescription></DialogHeader><DialogFooter><Button variant="secondary" onClick={() => setDiscardOpen(false)}>Continuar editando</Button><Button variant="destructive" onClick={() => { setDiscardOpen(false); router.push(detailHref); }}>Descartar alterações</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={changingStatus} onOpenChange={(open) => { if (!open && !statusBusy) setChangingStatus(false); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{details?.status === "ATIVA" ? "Bloquear empresa" : "Desbloquear empresa"}</DialogTitle>
          <DialogDescription>{details?.status === "ATIVA"
            ? `Bloquear ${details?.nomeFantasia} impedirá o acesso à empresa e revogará as sessões ativas dos seus usuários.`
            : `Desbloquear ${details?.nomeFantasia} permitirá novo acesso às contas elegíveis. As sessões revogadas não serão restauradas automaticamente.`}</DialogDescription></DialogHeader>
        <DialogBody><Label htmlFor="detail-status-reason">Justificativa obrigatória</Label>
          <Textarea id="detail-status-reason" className="mt-2" value={statusReason} onChange={(event) => { setStatusReason(event.target.value); setStatusTouched(true); }}
            onBlur={() => setStatusTouched(true)} disabled={statusBusy} required
            aria-invalid={statusTouched && !normalizeStatusJustification(statusReason) || undefined}
            aria-describedby={statusTouched && !normalizeStatusJustification(statusReason) ? "detail-status-error" : undefined} />
          <p className="mt-2 text-xs text-muted">Informe de 10 a 500 caracteres.</p>
          {statusTouched && !normalizeStatusJustification(statusReason) && <p id="detail-status-error" role="alert" className="mt-2 text-sm text-danger">A justificativa deve ter de 10 a 500 caracteres.</p>}
          {statusError && <p role="alert" className="mt-2 text-sm text-danger">{statusError}</p>}
        </DialogBody>
        <DialogFooter><Button variant="secondary" disabled={statusBusy} onClick={() => setChangingStatus(false)}>Cancelar</Button>
          <Button variant={details?.status === "ATIVA" ? "destructive" : "primary"} loading={statusBusy}
            disabled={!normalizeStatusJustification(statusReason)} onClick={() => void confirmStatus()}>{details?.status === "ATIVA" ? "Confirmar bloqueio" : "Confirmar desbloqueio"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
