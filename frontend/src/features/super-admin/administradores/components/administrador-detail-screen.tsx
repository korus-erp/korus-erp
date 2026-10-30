"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { EmpresaListItem } from "../../empresas/model/empresa-list-item";
import { empresasService } from "../../empresas/services";
import { EmpresasRequestError } from "../../empresas/services/http-empresas-service";
import { normalizeAccountJustification, type Administrador, type ConviteAdministrativo, type ContaStatusAction } from "../model/administrador";
import { administradoresService, AdministradoresRequestError } from "../services/administradores-service";

type AccountView = { status: "loading" } | { status: "success"; item: Administrador } |
  { status: "not-found" } | { status: "error"; message: string };
type CompanyView = { status: "loading" } | { status: "success"; item: EmpresaListItem } |
  { status: "error" };
type InviteView = { status: "loading" } | { status: "success"; item: ConviteAdministrativo } |
  { status: "error"; message: string };

const dateFormatter = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });
const stateLabels = {
  PENDENTE_ATIVACAO: { text: "Pendente de ativação", tone: "warning" },
  ATIVA: { text: "Ativa", tone: "success" },
  BLOQUEADA: { text: "Bloqueada", tone: "danger" },
  DESATIVADA: { text: "Desativada", tone: "neutral" },
} as const;

function inviteLabel(invite: ConviteAdministrativo): string {
  if (invite.estado === null) return "Convite ainda não solicitado";
  if (invite.estado === "SOLICITADO") return "Solicitação registrada";
  if (invite.estado === "PROCESSANDO") return "Envio em processamento";
  if (invite.estado === "CONSUMIDO") return "Convite utilizado";
  return invite.podeSolicitar ? "Convite anterior expirado" : "Envio aceito pelo servidor de e-mail";
}

export function AdministradorDetailScreen({ empresaId, usuarioId, returnHref }: {
  empresaId: string; usuarioId: string; returnHref: string;
}) {
  const notify = useToast();
  const router = useRouter();
  const [account, setAccount] = useState<AccountView>({ status: "loading" });
  const [company, setCompany] = useState<CompanyView>({ status: "loading" });
  const [invite, setInvite] = useState<InviteView>({ status: "loading" });
  const [accountRefresh, setAccountRefresh] = useState(0);
  const [inviteRefresh, setInviteRefresh] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [statusAction, setStatusAction] = useState<ContaStatusAction | null>(null);
  const [reason, setReason] = useState("");
  const [reasonTouched, setReasonTouched] = useState(false);
  const [statusError, setStatusError] = useFeedbackState<string | null>(null, "error");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteError, setInviteError] = useFeedbackState<string | null>(null, "error");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const companyHref = `/admin/empresas/${empresaId}?retorno=${encodeURIComponent(returnHref)}`;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    empresasService.get(empresaId, controller.signal).then(
      (item) => { if (active) setCompany({ status: "success", item }); },
      (cause: unknown) => {
        if (!active) return;
        if (cause instanceof EmpresasRequestError && cause.kind === "unauthenticated") router.replace("/login");
        else setCompany({ status: "error" });
      },
    );
    return () => { active = false; controller.abort(); };
  }, [empresaId, router]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    administradoresService.get(empresaId, usuarioId, controller.signal).then(
      (item) => { if (active) setAccount({ status: "success", item }); },
      (cause: unknown) => {
        if (!active) return;
        if (cause instanceof AdministradoresRequestError && cause.kind === "unauthenticated") router.replace("/login");
        else if (cause instanceof AdministradoresRequestError && cause.kind === "not-found") setAccount({ status: "not-found" });
        else setAccount({ status: "error", message: cause instanceof AdministradoresRequestError && cause.kind === "forbidden"
          ? "Seu perfil não permite consultar este administrador." : "Não foi possível carregar o administrador." });
      },
    );
    return () => { active = false; controller.abort(); };
  }, [empresaId, usuarioId, accountRefresh, router]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    administradoresService.getInviteStatus(empresaId, usuarioId, controller.signal).then(
      (item) => { if (active) setInvite({ status: "success", item }); },
      (cause: unknown) => {
        if (!active) return;
        if (cause instanceof AdministradoresRequestError && cause.kind === "unauthenticated") router.replace("/login");
        else setInvite({ status: "error", message: cause instanceof AdministradoresRequestError && cause.kind === "forbidden"
          ? "Seu perfil não permite consultar convites." : "Não foi possível consultar o estado do convite." });
      },
    );
    return () => { active = false; controller.abort(); };
  }, [empresaId, usuarioId, inviteRefresh, router]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (window.sessionStorage.getItem(`korus:administrador-criado:${usuarioId}`) === "1") {
          window.sessionStorage.removeItem(`korus:administrador-criado:${usuarioId}`);
          setFeedback("Administrador cadastrado. O convite ainda não foi solicitado.");
        }
      } catch { /* O detalhe permanece utilizável sem armazenamento de sessão. */ }
    });
    return () => window.clearTimeout(timer);
  }, [usuarioId]);

  function openStatus(action: ContaStatusAction) {
    setStatusAction(action); setReason(""); setReasonTouched(false); setStatusError(null);
  }

  async function confirmStatus() {
    const justification = normalizeAccountJustification(reason);
    if (!statusAction || !justification || lock.current) { setReasonTouched(true); return; }
    lock.current = true; setBusy(true); setStatusError(null);
    try {
      await administradoresService.changeAccountStatus(usuarioId, statusAction, justification);
      notify({ type: "success", title: "Status atualizado", message: statusAction === "bloquear" ? "Conta bloqueada. As sessões anteriores foram revogadas." : "Conta desbloqueada. É necessário entrar novamente." });
      setStatusAction(null);
      setAccount({ status: "loading" }); setAccountRefresh((value) => value + 1);
      setFeedback(statusAction === "bloquear" ? "Conta bloqueada. As sessões anteriores foram revogadas." : "Conta desbloqueada. É necessário entrar novamente.");
    } catch (cause) {
      if (cause instanceof AdministradoresRequestError && cause.kind === "unauthenticated") { notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar esta operação." }); router.replace("/login"); }
      else setStatusError(cause instanceof AdministradoresRequestError && cause.kind === "conflict"
        ? "O estado da conta mudou ou esta ação não é permitida. Atualize os dados."
        : cause instanceof AdministradoresRequestError && cause.kind === "forbidden"
          ? "Seu perfil não permite alterar esta conta."
          : cause instanceof AdministradoresRequestError && cause.kind === "not-found"
            ? "Conta não encontrada." : "Não foi possível alterar a conta. A justificativa foi mantida.");
    } finally { lock.current = false; setBusy(false); }
  }

  async function confirmInvite() {
    if (lock.current || invite.status !== "success" || !invite.item.podeSolicitar) return;
    lock.current = true; setBusy(true); setInviteError(null);
    try {
      await administradoresService.requestInvite(usuarioId);
      notify({ type: "info", title: "Solicitação de convite registrada", message: "O envio ainda não foi confirmado." });
      setInviteOpen(false); setInvite({ status: "loading" }); setInviteRefresh((value) => value + 1);
      setFeedback("Solicitação de convite registrada. O envio ainda não foi confirmado.");
    } catch (cause) {
      if (cause instanceof AdministradoresRequestError && cause.kind === "unauthenticated") { notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar esta operação." }); router.replace("/login"); }
      else setInviteError(cause instanceof AdministradoresRequestError && cause.kind === "conflict"
        ? "A conta ou o convite mudou de estado. Atualize os dados antes de tentar novamente."
        : cause instanceof AdministradoresRequestError && cause.kind === "forbidden"
          ? "Seu perfil não permite solicitar convites."
          : cause instanceof AdministradoresRequestError && cause.kind === "not-found"
            ? "Administrador não encontrado." : "Não foi possível solicitar o convite. Tente novamente.");
    } finally { lock.current = false; setBusy(false); }
  }

  const item = account.status === "success" ? account.item : null;
  const companyItem = company.status === "success" ? company.item : null;
  const inviteItem = invite.status === "success" ? invite.item : null;
  const badge = item ? stateLabels[item.estado] : null;
  const action = item?.estado === "ATIVA" ? "bloquear" : item?.estado === "BLOQUEADA" ? "desbloquear" : null;

  return <div className="space-y-6">
    <header><Link href={companyHref} className="text-sm text-muted hover:underline focus-visible:outline-2 focus-visible:outline-primary">Empresas / {companyItem?.nomeFantasia ?? "Empresa"} / Administrador</Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-bold text-ink sm:text-[2rem]">{item?.nome ?? "Detalhe do administrador"}</h1><p className="mt-1 text-sm text-muted">Administrador · {companyItem?.nomeFantasia ?? "Empresa"}</p></div>
        {item && badge && <div className="flex flex-wrap items-center gap-3"><Badge tone={badge.tone}>{badge.text}</Badge>{action && <Button variant={action === "bloquear" ? "destructive" : "secondary"} onClick={() => openStatus(action)}>{action === "bloquear" ? "Bloquear administrador" : "Desbloquear administrador"}</Button>}</div>}</div>
    </header>
    {feedback && <p role="status" className="rounded-control border border-success bg-success-soft p-4 text-sm text-ink">{feedback}</p>}
    {account.status === "loading" && <LoadingState message="Carregando administrador…" />}
    {account.status === "not-found" && <p role="alert" className="text-sm text-danger">Administrador não encontrado nesta empresa.</p>}
    {account.status === "error" && <ErrorState title="Não foi possível carregar o administrador" description={account.message} onRetry={() => { setAccount({ status: "loading" }); setAccountRefresh((value) => value + 1); }} />}
    {item && <>
      <Card className="p-5 sm:p-6"><h2 className="text-xl font-semibold text-ink">Identificação</h2><dl className="mt-5 grid gap-5 text-sm sm:grid-cols-2"><div><dt className="text-muted">Nome completo</dt><dd className="mt-1 font-semibold">{item.nome}</dd></div><div><dt className="text-muted">E-mail</dt><dd className="mt-1 font-semibold">{item.email}</dd></div><div><dt className="text-muted">Perfil</dt><dd className="mt-1 font-semibold">Administrador</dd></div><div><dt className="text-muted">Empresa</dt><dd className="mt-1 font-semibold">{companyItem?.nomeFantasia ?? "Indisponível"}</dd></div><div><dt className="text-muted">Cadastro</dt><dd className="mt-1 font-semibold">{dateFormatter.format(new Date(item.createdAt))}</dd></div><div><dt className="text-muted">Última atualização</dt><dd className="mt-1 font-semibold">{dateFormatter.format(new Date(item.updatedAt))}</dd></div></dl></Card>
      <Card className="p-5 sm:p-6"><h2 className="text-xl font-semibold text-ink">Situação de acesso</h2><dl className="mt-5 grid gap-5 text-sm sm:grid-cols-2"><div><dt className="text-muted">Estado da conta</dt><dd className="mt-1"><Badge tone={badge!.tone}>{badge!.text}</Badge></dd></div><div><dt className="text-muted">Estado da empresa</dt><dd className="mt-1">{companyItem ? <Badge tone={companyItem.status === "ATIVA" ? "success" : "danger"}>{companyItem.status === "ATIVA" ? "Ativa" : "Bloqueada"}</Badge> : "Indisponível"}</dd></div></dl><p className={`mt-5 rounded-control p-3 text-sm ${companyItem?.status === "BLOQUEADA" || item.estado === "BLOQUEADA" ? "bg-danger-soft text-danger" : item.estado === "ATIVA" ? "bg-success-soft text-success" : "bg-warning-soft text-warning"}`}>{item.estado === "PENDENTE_ATIVACAO" ? "A ativação da conta depende de um convite válido." : companyItem?.status === "BLOQUEADA" ? "O acesso está impedido pelo bloqueio da empresa." : item.estado === "BLOQUEADA" ? "O acesso desta conta está bloqueado." : item.estado === "ATIVA" ? "A conta está ativa conforme seu estado atual." : "A conta está desativada."}</p></Card>
      <Card className="p-5 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-4"><div><h2 className="text-xl font-semibold text-ink">Convite de acesso</h2>
        {invite.status === "loading" && <p className="mt-3 text-sm text-muted">Consultando convite…</p>}
        {invite.status === "error" && <p role="alert" className="mt-3 text-sm text-danger">{invite.message}</p>}
        {inviteItem && <><p className="mt-3 font-semibold text-ink">{inviteLabel(inviteItem)}</p><p className="mt-1 text-sm text-muted">Destinatário: {item.email}</p></>}
        </div>{inviteItem?.podeSolicitar && item.estado === "PENDENTE_ATIVACAO" && <Button onClick={() => { setInviteError(null); setInviteOpen(true); }}>{inviteItem.estado === "ENVIADO" ? "Solicitar novo convite" : "Solicitar convite"}</Button>}</div>
        {invite.status === "error" && <Button className="mt-3" variant="secondary" onClick={() => { setInvite({ status: "loading" }); setInviteRefresh((value) => value + 1); }}>Tentar novamente</Button>}
        <p className="mt-4 text-xs text-muted">O pedido de convite e a confirmação de envio são etapas separadas.</p></Card>
    </>}
    <Dialog open={statusAction !== null} onOpenChange={(open) => { if (!open && !busy) setStatusAction(null); }}><DialogContent><DialogHeader><DialogTitle>{statusAction === "bloquear" ? "Bloquear administrador" : "Desbloquear administrador"}</DialogTitle><DialogDescription>{statusAction === "bloquear" ? `Bloquear ${item?.nome ?? "esta conta"} interrompe seu acesso e revoga sua sessão. Os demais usuários não serão afetados.` : `Desbloquear ${item?.nome ?? "esta conta"} não restaura sessões anteriores nem altera o estado da empresa.`}</DialogDescription></DialogHeader><DialogBody><Label htmlFor="account-reason">Justificativa obrigatória</Label><Textarea id="account-reason" className="mt-2" value={reason} onChange={(event) => { setReason(event.target.value); setReasonTouched(true); }} disabled={busy} required aria-invalid={reasonTouched && !normalizeAccountJustification(reason) || undefined} aria-describedby={reasonTouched && !normalizeAccountJustification(reason) ? "account-reason-error" : undefined} />{reasonTouched && !normalizeAccountJustification(reason) && <p id="account-reason-error" role="alert" className="mt-2 text-sm text-danger">Informe a justificativa.</p>}{statusError && <p role="alert" className="mt-2 text-sm text-danger">{statusError}</p>}</DialogBody><DialogFooter><Button variant="secondary" disabled={busy} onClick={() => setStatusAction(null)}>Cancelar</Button><Button variant={statusAction === "bloquear" ? "destructive" : "primary"} loading={busy} disabled={!normalizeAccountJustification(reason)} onClick={() => void confirmStatus()}>{statusAction === "bloquear" ? "Confirmar bloqueio" : "Confirmar desbloqueio"}</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={inviteOpen} onOpenChange={(open) => { if (!busy) setInviteOpen(open); }}><DialogContent><DialogHeader><DialogTitle>Solicitar convite de acesso?</DialogTitle><DialogDescription>O convite será solicitado para {item?.email ?? "este administrador"}. A resposta confirma o pedido, não o envio do e-mail.</DialogDescription></DialogHeader>{inviteError && <p role="alert" className="text-sm text-danger">{inviteError}</p>}<DialogFooter><Button variant="secondary" disabled={busy} onClick={() => setInviteOpen(false)}>Cancelar</Button><Button loading={busy} onClick={() => void confirmInvite()}>Confirmar solicitação</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
