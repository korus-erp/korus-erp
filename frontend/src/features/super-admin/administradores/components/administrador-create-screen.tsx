"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { normalizeAdminEmail, normalizeAdminName } from "../../empresas/model/empresa-cadastro";
import type { EmpresaListItem } from "../../empresas/model/empresa-list-item";
import { empresasService } from "../../empresas/services";
import { EmpresasRequestError } from "../../empresas/services/http-empresas-service";
import { administradoresService, AdministradoresRequestError } from "../services/administradores-service";

type CompanyView = { status: "loading" } | { status: "success"; item: EmpresaListItem } |
  { status: "error"; message: string };

export function AdministradorCreateScreen({ empresaId, returnHref }: { empresaId: string; returnHref: string }) {
  const notify = useToast();
  const router = useRouter();
  const [company, setCompany] = useState<CompanyView>({ status: "loading" });
  const [retry, setRetry] = useState(0);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useFeedbackState<string | null>(null, "error");
  const [discardOpen, setDiscardOpen] = useState(false);
  const lock = useRef(false);
  const companyHref = `/admin/empresas/${empresaId}?retorno=${encodeURIComponent(returnHref)}`;
  const hasDraft = Boolean(name || email);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    empresasService.get(empresaId, controller.signal).then(
      (item) => { if (active) setCompany({ status: "success", item }); },
      (cause: unknown) => {
        if (!active) return;
        if (cause instanceof EmpresasRequestError && cause.kind === "unauthenticated") router.replace("/login");
        else setCompany({ status: "error", message: cause instanceof EmpresasRequestError && cause.kind === "forbidden"
          ? "Seu perfil não permite consultar esta empresa." : cause instanceof EmpresasRequestError && cause.kind === "not-found"
            ? "Empresa não encontrada." : "Não foi possível carregar a empresa." });
      },
    );
    return () => { active = false; controller.abort(); };
  }, [empresaId, retry, router]);

  function cancel() {
    if (lock.current) return;
    if (hasDraft) setDiscardOpen(true);
    else router.push(companyHref);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || company.status !== "success") return;
    setTouched(true);
    const nome = normalizeAdminName(name);
    const normalizedEmail = normalizeAdminEmail(email);
    if (!nome || !normalizedEmail) {
      notify({ type: "warning", title: "Revise os dados", message: "Confira nome e e-mail." });
      document.getElementById(!nome ? "admin-name" : "admin-email")?.focus();
      return;
    }
    lock.current = true; setBusy(true); setError(null);
    try {
      const created = await administradoresService.create(empresaId, { nome, email: normalizedEmail });
      notify({ type: "success", title: "Administrador cadastrado", message: "O convite ainda não foi solicitado." });
      try { window.sessionStorage.setItem(`korus:administrador-criado:${created.id}`, "1"); } catch { /* A navegação continua. */ }
      router.push(`/admin/empresas/${empresaId}/administradores/${created.id}?retorno=${encodeURIComponent(returnHref)}`);
    } catch (cause) {
      if (cause instanceof AdministradoresRequestError && cause.kind === "unauthenticated") { notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar esta operação." }); router.replace("/login"); }
      else setError(cause instanceof AdministradoresRequestError && cause.kind === "conflict"
        ? "Este e-mail já está cadastrado. Corrija o endereço e tente novamente."
        : cause instanceof AdministradoresRequestError && cause.kind === "forbidden"
          ? "Seu perfil não permite cadastrar administradores."
          : cause instanceof AdministradoresRequestError && cause.kind === "not-found"
            ? "Empresa não encontrada. Volte ao detalhe e atualize os dados."
            : cause instanceof AdministradoresRequestError && cause.kind === "invalid"
              ? "Confira os campos informados." : "Não foi possível cadastrar o administrador. Os dados foram mantidos.");
    } finally { lock.current = false; setBusy(false); }
  }

  return <div className="space-y-6">
    <header><Link href={companyHref} onClick={(event) => { event.preventDefault(); cancel(); }} className="text-sm text-muted hover:underline focus-visible:outline-2 focus-visible:outline-primary">Empresas / Administradores / Novo administrador</Link>
      <h1 className="mt-2 text-2xl font-bold text-ink sm:text-[2rem]">Novo administrador</h1>
      <p className="mt-2 text-sm text-muted">Cadastre um responsável pela empresa.</p></header>
    {company.status === "loading" && <LoadingState message="Carregando empresa…" />}
    {company.status === "error" && <ErrorState title="Não foi possível abrir o cadastro" description={company.message} onRetry={() => { setCompany({ status: "loading" }); setRetry((value) => value + 1); }} />}
    {company.status === "success" && <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,26rem)] lg:items-start">
      <Card className="p-5 sm:p-6"><h2 className="text-xl font-semibold text-ink">Dados do administrador</h2>
        <form noValidate aria-busy={busy || undefined} onSubmit={(event) => void submit(event)} className="mt-6 space-y-5">
          <div className="space-y-2"><Label htmlFor="admin-company">Empresa</Label><Input id="admin-company" value={company.item.nomeFantasia} readOnly aria-readonly="true" className="bg-subtle" /><p className="text-xs text-muted">Este administrador será vinculado à empresa selecionada.</p></div>
          <div className="space-y-2"><Label htmlFor="admin-name">Nome completo</Label><Input id="admin-name" value={name} onChange={(event) => setName(event.target.value)} disabled={busy} autoComplete="name" required aria-invalid={touched && !normalizeAdminName(name) || undefined} aria-describedby={touched && !normalizeAdminName(name) ? "admin-name-error" : undefined} />{touched && !normalizeAdminName(name) && <p id="admin-name-error" role="alert" className="text-sm text-danger">Informe um nome de até 200 caracteres.</p>}</div>
          <div className="space-y-2"><Label htmlFor="admin-email">E-mail</Label><Input id="admin-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} disabled={busy} autoComplete="email" maxLength={254} required aria-invalid={touched && !normalizeAdminEmail(email) || undefined} aria-describedby={touched && !normalizeAdminEmail(email) ? "admin-email-error" : undefined} />{touched && !normalizeAdminEmail(email) && <p id="admin-email-error" role="alert" className="text-sm text-danger">Informe um e-mail válido de até 254 caracteres.</p>}</div>
          <div className="space-y-2"><Label htmlFor="admin-profile">Perfil</Label><Input id="admin-profile" value="Administrador" readOnly aria-readonly="true" className="bg-subtle" /></div>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex flex-wrap justify-between gap-3 border-t border-line pt-5"><Button type="button" variant="secondary" disabled={busy} onClick={cancel}>Cancelar</Button><Button type="submit" loading={busy}>Cadastrar administrador</Button></div>
        </form>
      </Card>
      <Card className="p-5 sm:p-6"><h2 className="text-xl font-semibold text-ink">Resumo do cadastro</h2><dl className="mt-5 space-y-4 text-sm"><div><dt className="text-muted">Empresa</dt><dd className="mt-1 font-semibold">{company.item.nomeFantasia}</dd></div><div><dt className="text-muted">Status da empresa</dt><dd className="mt-1"><Badge tone={company.item.status === "ATIVA" ? "success" : "danger"}>{company.item.status === "ATIVA" ? "Ativa" : "Bloqueada"}</Badge></dd></div><div><dt className="text-muted">Perfil</dt><dd className="mt-1 font-semibold">Administrador</dd></div><div><dt className="text-muted">Convite</dt><dd className="mt-1 font-semibold">Não solicitado</dd></div></dl><p className="mt-5 rounded-control bg-success-soft p-3 text-sm text-success">O administrador define sua senha ao ativar a conta por convite.</p></Card>
    </div>}
    <Dialog open={discardOpen} onOpenChange={setDiscardOpen}><DialogContent><DialogHeader><DialogTitle>Descartar cadastro?</DialogTitle><DialogDescription>Nome e e-mail preenchidos serão perdidos.</DialogDescription></DialogHeader><DialogFooter><Button variant="secondary" onClick={() => setDiscardOpen(false)}>Continuar editando</Button><Button variant="destructive" onClick={() => router.push(companyHref)}>Descartar rascunho</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
