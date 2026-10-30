"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { MaskedInput, formatMask } from "@/components/ui/masked-input";
import { normalizeAdminEmail, normalizeAdminName, normalizeCadastro, normalizeCnpj, type CadastroEmpresa, type EmpresaCriada } from "../model/empresa-cadastro";
import { administradoresService } from "../../administradores/services/administradores-service";
import { empresasService } from "../services";
import { EmpresasRequestError } from "../services/http-empresas-service";

const steps = ["Empresa", "Primeira filial", "Administrador", "Revisão"] as const;
const initial: CadastroEmpresa = {
  razaoSocial: "", nomeFantasia: "", cnpj: "",
  primeiraFilial: { nome: "", endereco: "", contato: "", cnpj: "" },
  administrador: { nome: "", email: "" },
};

function invalidField(form: CadastroEmpresa, step: number): string | null {
  if (step === 0) {
    if (!form.razaoSocial.trim()) return "empresa-razao";
    if (!form.nomeFantasia.trim()) return "empresa-fantasia";
    if (!normalizeCnpj(form.cnpj)) return "empresa-cnpj";
  }
  if (step === 1) {
    if (!form.primeiraFilial.nome.trim()) return "filial-nome";
    const company = normalizeCnpj(form.cnpj);
    const branch = normalizeCnpj(form.primeiraFilial.cnpj);
    if (!branch || !company || company.slice(0, 8) !== branch.slice(0, 8)) return "filial-cnpj";
    if (!form.primeiraFilial.endereco.trim()) return "filial-endereco";
    if (!form.primeiraFilial.contato.trim()) return "filial-contato";
  }
  if (step === 2) {
    if (!normalizeAdminName(form.administrador.nome)) return "administrador-nome";
    if (!normalizeAdminEmail(form.administrador.email)) return "administrador-email";
  }
  return null;
}

function Field({ id, label, value, onChange, error, children, type = "text" }: {
  id: string; label: string; value: string; onChange: (value: string) => void;
  error?: string | null; children?: ReactNode; type?: "text" | "email";
}) {
  return <div className="space-y-2">
    <Label htmlFor={id}>{label}</Label>
    <Input id={id} value={value} onChange={(event) => onChange(event.target.value)} type={type} required
      aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-error` : undefined} />
    {children}
    {error && <p id={`${id}-error`} className="text-sm text-danger" role="alert">{error}</p>}
  </div>;
}

function CnpjField({ id, label, value, onChange, error }: {
  id: string; label: string; value: string; onChange: (value: string) => void; error?: string | null;
}) {
  return <div className="space-y-2">
    <Label htmlFor={id}>{label}</Label>
    <MaskedInput id={id} mask="cnpj" value={value} onChange={onChange} required
      aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-error` : undefined} />
    {error && <p id={`${id}-error`} className="text-sm text-danger" role="alert">{error}</p>}
  </div>;
}

function Summary({ form, solicitarConvite }: { form: CadastroEmpresa; solicitarConvite: boolean }) {
  return <Card className="p-5 lg:sticky lg:top-6 lg:self-start">
    <h2 className="text-xl font-semibold text-ink">Resumo do cadastro</h2>
    <dl className="mt-5 space-y-5 text-sm">
      <div className="space-y-3"><div><dt className="text-xs text-muted">Empresa</dt><dd className="mt-1 font-semibold">{form.nomeFantasia || "Ainda não informado"}</dd></div>
        <div><dt className="text-xs text-muted">Razão social</dt><dd className="mt-1 font-semibold">{form.razaoSocial || "Ainda não informado"}</dd></div>
        <div><dt className="text-xs text-muted">CNPJ</dt><dd className="mt-1 font-semibold">{form.cnpj ? formatMask(form.cnpj, "cnpj") : "Ainda não informado"}</dd></div></div>
      <div className="space-y-3 border-t border-line pt-4"><div><dt className="text-xs text-muted">Primeira filial</dt><dd className="mt-1 font-semibold">{form.primeiraFilial.nome || "Ainda não informado"}</dd></div>
        {form.primeiraFilial.nome && <p className="text-xs text-muted">{form.primeiraFilial.cnpj === form.cnpj ? "Mesmo CNPJ da empresa" : "CNPJ próprio da filial"}</p>}</div>
      <div className="space-y-3 border-t border-line pt-4"><div><dt className="text-xs text-muted">Administrador</dt><dd className="mt-1 font-semibold">{form.administrador.nome || "Ainda não informado"}</dd></div>
        <div><dt className="text-xs text-muted">Convite</dt><dd className="mt-1 font-semibold">{solicitarConvite ? "Solicitar após o cadastro" : "Não solicitado"}</dd></div></div>
    </dl>
    <p className="mt-5 rounded-control border border-success/20 bg-success-soft p-3 text-sm text-success">A empresa, a primeira filial e o administrador serão criados juntos.</p>
  </Card>;
}

export function EmpresaCreateScreen({ returnHref = "/admin/empresas" }: { returnHref?: string }) {
  const notify = useToast();
  const router = useRouter();
  const [form, setForm] = useState<CadastroEmpresa>(initial);
  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [touched, setTouched] = useState(false);
  const [sameCnpj, setSameCnpj] = useState(true);
  const [ownCnpj, setOwnCnpj] = useState("");
  const [busy, setBusy] = useState(false);
  const [solicitarConvite, setSolicitarConvite] = useState(false);
  const [createdWithoutInvite, setCreatedWithoutInvite] = useState<EmpresaCriada | null>(null);
  const [error, setError] = useFeedbackState<string | null>(null, "error");
  const [discardOpen, setDiscardOpen] = useState(false);
  const lock = useRef(false);
  const confirmationRequested = useRef(false);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const hasDraft = Boolean(form.razaoSocial || form.nomeFantasia || form.cnpj || form.primeiraFilial.nome ||
    form.primeiraFilial.endereco || form.primeiraFilial.contato || form.administrador.nome || form.administrador.email);

  function requestCancel() {
    if (lock.current) return;
    if (hasDraft) setDiscardOpen(true);
    else router.push(returnHref);
  }

  function go(index: number) {
    if (lock.current || index > maxStep) return;
    if (index > step) {
      for (let previous = 0; previous < index; previous++) {
        const field = invalidField(form, previous);
        if (field) { notify({ type: "warning", title: "Revise os dados", message: "Confira os campos destacados." });
          setStep(previous); setTouched(true);
          queueMicrotask(() => document.getElementById(field)?.focus());
          return;
        }
      }
    }
    setStep(index); setTouched(false); setError(null);
    queueMicrotask(() => heading.current?.focus());
  }

  function company(key: "razaoSocial" | "nomeFantasia" | "cnpj", value: string) {
    setForm((old) => ({ ...old, [key]: value,
      primeiraFilial: sameCnpj && key === "cnpj" ? { ...old.primeiraFilial, cnpj: value } : old.primeiraFilial }));
  }

  function branch(key: keyof CadastroEmpresa["primeiraFilial"], value: string) {
    if (key === "cnpj" && !sameCnpj) setOwnCnpj(value);
    setForm((old) => ({ ...old, primeiraFilial: { ...old.primeiraFilial, [key]: value } }));
  }

  function admin(key: keyof CadastroEmpresa["administrador"], value: string) {
    setForm((old) => ({ ...old, administrador: { ...old.administrador, [key]: value } }));
  }

  function validateCurrentStep() {
    setTouched(true);
    const field = invalidField(form, step);
    if (field) { notify({ type: "warning", title: "Revise os dados", message: "Confira os campos destacados." }); document.getElementById(field)?.focus(); return false; }
    return true;
  }

  function goToNextStep() {
    if (lock.current || step >= 3 || !validateCurrentStep()) return;
    const next = step + 1;
    setMaxStep(Math.max(maxStep, next));
    goForward(next);
  }

  function goForward(next: number) {
    setStep(next); setTouched(false); setError(null);
    queueMicrotask(() => heading.current?.focus());
  }

  async function submitRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const explicitConfirmation = confirmationRequested.current &&
      (!submitter || submitter === confirmButton.current);
    confirmationRequested.current = false;
    if (step !== 3 || !explicitConfirmation || lock.current) return;
    for (let index = 0; index < 3; index++) {
      const field = invalidField(form, index);
      if (field) { notify({ type: "warning", title: "Revise os dados", message: "Confira os campos destacados." }); goForward(index); setTouched(true); queueMicrotask(() => document.getElementById(field)?.focus()); return; }
    }
    const payload = normalizeCadastro(form);
    if (!payload) { setError("Confira os dados do cadastro."); return; }
    lock.current = true; setBusy(true); setError(null);
    try {
      const created = await empresasService.create(payload);
      if (solicitarConvite) {
        try {
          await administradoresService.requestInvite(created.administrador.id);
        } catch {
          // O cadastro já foi confirmado: não oferecer uma nova criação.
          setCreatedWithoutInvite(created);
          notify({ type: "warning", title: "Empresa cadastrada", message: "O cadastro foi concluído, mas não foi possível solicitar o convite." });
          return;
        }
      }
      notify({ type: "success", title: "Empresa cadastrada", message: solicitarConvite ? "Cadastro concluído. Solicitação de convite registrada; envio ainda não confirmado." : "Cadastro concluído. Nenhum convite foi solicitado." });
      try { window.sessionStorage.setItem("korus:empresa-criada", "1"); } catch { /* Navegação continua sem aviso persistido. */ }
      router.push(returnHref);
    } catch (cause) {
      if (cause instanceof EmpresasRequestError && cause.kind === "unauthenticated") { notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar esta operação." }); router.replace("/login"); }
      else setError(cause instanceof EmpresasRequestError && cause.kind === "conflict"
        ? "CNPJ ou e-mail já cadastrado, ou CNPJ incompatível com a primeira filial. Revise os dados e tente novamente."
        : cause instanceof EmpresasRequestError && cause.kind === "invalid-request"
          ? "Confira os campos informados. Os dados foram mantidos para correção."
          : cause instanceof EmpresasRequestError && cause.kind === "forbidden"
            ? "Seu perfil não permite cadastrar empresas."
            : cause instanceof EmpresasRequestError && cause.kind === "not-found"
              ? "Cadastro não encontrado. Atualize a página e tente novamente."
          : "Não foi possível criar a empresa. Os dados foram mantidos para nova tentativa.");
    } finally { lock.current = false; setBusy(false); }
  }

  const companyCnpj = normalizeCnpj(form.cnpj);
  const branchCnpj = normalizeCnpj(form.primeiraFilial.cnpj);
  const branchError = !branchCnpj ? "Informe um CNPJ válido." : companyCnpj?.slice(0, 8) !== branchCnpj.slice(0, 8) ? "A raiz do CNPJ deve ser igual à da empresa." : null;

  if (createdWithoutInvite) return <Card className="space-y-4 p-6">
    <h1 className="text-2xl font-bold text-ink">Empresa cadastrada</h1>
    <p role="alert">A empresa, a primeira filial e o administrador foram criados. Não foi possível confirmar a solicitação do convite. Consulte o administrador para verificar o estado e solicitar o envio, se disponível.</p>
    <Link className="block font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-primary"
      href={`/admin/empresas/${createdWithoutInvite.id}/administradores/${createdWithoutInvite.administrador.id}`}>Consultar convite do administrador</Link>
    <Link className="block font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-primary" href={returnHref}>Voltar para empresas</Link>
  </Card>;

  return <div className="space-y-6">
    <header>
      <Link href={returnHref} onClick={(event) => { event.preventDefault(); requestCancel(); }} className="text-sm font-medium text-muted underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">Empresas / Nova empresa</Link>
      <h1 className="mt-2 text-2xl font-bold text-ink sm:text-[2rem]">Nova empresa</h1>
      <p className="mt-2 text-sm text-muted">Cadastre a empresa, a primeira filial e o administrador.</p>
    </header>
    <nav aria-label="Etapas do cadastro" className="grid grid-cols-2 gap-2 rounded-control border border-line bg-surface p-3 md:grid-cols-4">
      {steps.map((label, index) => <button key={label} type="button" onClick={() => go(index)} disabled={busy || index > maxStep}
        aria-current={index === step ? "step" : undefined}
        className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-control px-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed ${index === step ? "font-semibold text-ink" : "text-muted"}`}>
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${index === step ? "bg-primary text-primary-foreground" : index < maxStep ? "bg-success-soft text-success" : "border border-line bg-surface text-muted"}`} aria-hidden="true">
          {index < maxStep && index !== step ? <Check className="h-4 w-4" /> : index + 1}
        </span>
        <span>{label}<span className="sr-only"> — {busy && index === step ? "processando" : index === step ? "etapa atual" : index < maxStep ? "concluída" : "pendente"}</span></span>
      </button>)}
    </nav>
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,26rem)] lg:items-start">
      <Card className="min-w-0 p-5 sm:p-6">
        <form noValidate aria-busy={busy || undefined} onSubmit={(event) => void submitRegistration(event)}>
          <h2 ref={heading} tabIndex={-1} aria-label={steps[step]} className="text-xl font-semibold text-ink focus:outline-none">{["Dados da empresa", "Dados da primeira filial", "Primeiro administrador", "Revisar cadastro"][step]}</h2>
          {step === 0 && <p className="mt-4 text-sm text-muted">Preencha a identidade cadastral da empresa. Todos os campos são obrigatórios.</p>}
          <div className="mt-6 space-y-5">
            {step === 0 && <>
              <Field id="empresa-razao" label="Razão social" value={form.razaoSocial} onChange={(value) => company("razaoSocial", value)} error={touched && !form.razaoSocial.trim() ? "Informe a razão social." : null} />
              <Field id="empresa-fantasia" label="Nome fantasia" value={form.nomeFantasia} onChange={(value) => company("nomeFantasia", value)} error={touched && !form.nomeFantasia.trim() ? "Informe o nome fantasia." : null} />
              <CnpjField id="empresa-cnpj" label="CNPJ" value={form.cnpj} onChange={(value) => company("cnpj", value)} error={touched && !companyCnpj ? "Informe um CNPJ válido, numérico ou alfanumérico." : null} />
            </>}
            {step === 1 && <>
              <Field id="filial-nome" label="Nome da filial" value={form.primeiraFilial.nome} onChange={(value) => branch("nome", value)} error={touched && !form.primeiraFilial.nome.trim() ? "Informe o nome da filial." : null} />
              <Field id="filial-endereco" label="Endereço" value={form.primeiraFilial.endereco} onChange={(value) => branch("endereco", value)} error={touched && !form.primeiraFilial.endereco.trim() ? "Informe o endereço." : null} />
              <Field id="filial-contato" label="Contato" value={form.primeiraFilial.contato} onChange={(value) => branch("contato", value)} error={touched && !form.primeiraFilial.contato.trim() ? "Informe o contato." : null}><p className="text-xs text-muted">Aceita telefone, e-mail ou outro contato.</p></Field>
              <fieldset className="space-y-3"><legend className="text-sm font-medium text-ink">CNPJ da primeira filial</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className={`flex cursor-pointer gap-3 rounded-control border p-4 text-sm ${sameCnpj ? "border-success bg-success-soft" : "border-line bg-surface"}`}><input type="radio" name="filial-cnpj-mode" aria-label="Utilizar o mesmo CNPJ da empresa" checked={sameCnpj} onChange={() => { setSameCnpj(true); setForm((old) => ({ ...old, primeiraFilial: { ...old.primeiraFilial, cnpj: old.cnpj } })); }} className="mt-1 accent-green-700" /><span><strong className="block text-ink">Utilizar o mesmo CNPJ da empresa</strong><span className="mt-1 block text-xs text-muted">A primeira filial compartilha o CNPJ da empresa.</span></span></label>
                  <label className={`flex cursor-pointer gap-3 rounded-control border p-4 text-sm ${!sameCnpj ? "border-success bg-success-soft" : "border-line bg-surface"}`}><input type="radio" name="filial-cnpj-mode" aria-label="Informar CNPJ próprio" checked={!sameCnpj} onChange={() => { setSameCnpj(false); setForm((old) => ({ ...old, primeiraFilial: { ...old.primeiraFilial, cnpj: ownCnpj || old.cnpj } })); }} className="mt-1 accent-green-700" /><span><strong className="block text-ink">Informar CNPJ próprio</strong><span className="mt-1 block text-xs text-muted">O CNPJ deve ter a mesma raiz da empresa.</span></span></label>
                </div>
              </fieldset>
              {sameCnpj ? <div className="space-y-2"><Label htmlFor="filial-cnpj-empresa">CNPJ da empresa</Label><Input id="filial-cnpj-empresa" value={formatMask(form.cnpj, "cnpj")} readOnly aria-readonly="true" className="bg-subtle" /></div>
                : <CnpjField id="filial-cnpj" label="CNPJ próprio da filial" value={form.primeiraFilial.cnpj} onChange={(value) => branch("cnpj", value)} error={touched ? branchError : null} />}
            </>}
            {step === 2 && <>
              <Field id="administrador-nome" label="Nome do administrador" value={form.administrador.nome} onChange={(value) => admin("nome", value)} error={touched && !normalizeAdminName(form.administrador.nome) ? "Informe um nome de até 200 caracteres." : null} />
              <Field id="administrador-email" label="E-mail do administrador" type="email" value={form.administrador.email} onChange={(value) => admin("email", value)} error={touched && !normalizeAdminEmail(form.administrador.email) ? "Informe um e-mail válido de até 254 caracteres." : null} />
              <div className="space-y-2"><Label htmlFor="administrador-perfil">Perfil</Label><Input id="administrador-perfil" value="Administrador" readOnly aria-readonly="true" className="bg-subtle" /></div>
              <div className="rounded-control border border-line p-4"><h3 className="font-semibold text-ink">Convite de acesso</h3>
                <label className={`mt-3 flex items-start gap-3 text-sm ${busy ? "cursor-not-allowed" : "cursor-pointer"}`}><Checkbox checked={solicitarConvite} disabled={busy}
                  onChange={(event) => setSolicitarConvite(event.target.checked)} className="mt-1" />
                  <span>Solicitar envio do convite após cadastrar</span></label>
                <p className="mt-2 text-sm text-muted">Ao confirmar o cadastro com esta opção, o envio será solicitado para o e-mail informado e processado automaticamente pela API. A solicitação não confirma o aceite pelo SMTP.</p></div>
            </>}
            {step === 3 && <>
              <p className="text-sm text-muted">Confira os dados antes de criar a empresa. Use Editar para retornar a uma etapa.</p>
              <section className="border-b border-line pb-5"><div className="flex items-center justify-between gap-3"><h3 className="text-lg font-semibold">Empresa</h3><Button type="button" variant="ghost" size="sm" onClick={() => go(0)} aria-label="Editar empresa">Editar</Button></div><dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-muted">Razão social</dt><dd className="font-semibold">{form.razaoSocial}</dd></div><div><dt className="text-muted">Nome fantasia</dt><dd className="font-semibold">{form.nomeFantasia}</dd></div><div><dt className="text-muted">CNPJ</dt><dd className="font-semibold">{formatMask(form.cnpj, "cnpj")}</dd></div></dl></section>
              <section className="border-b border-line pb-5"><div className="flex items-center justify-between gap-3"><h3 className="text-lg font-semibold">Primeira filial</h3><Button type="button" variant="ghost" size="sm" onClick={() => go(1)} aria-label="Editar primeira filial">Editar</Button></div><dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-muted">Nome</dt><dd className="font-semibold">{form.primeiraFilial.nome}</dd></div><div><dt className="text-muted">CNPJ</dt><dd className="font-semibold">{formatMask(form.primeiraFilial.cnpj, "cnpj")}</dd></div><div><dt className="text-muted">Endereço</dt><dd className="font-semibold">{form.primeiraFilial.endereco}</dd></div><div><dt className="text-muted">Contato</dt><dd className="font-semibold">{form.primeiraFilial.contato}</dd></div></dl></section>
              <section><div className="flex items-center justify-between gap-3"><h3 className="text-lg font-semibold">Primeiro administrador</h3><Button type="button" variant="ghost" size="sm" onClick={() => go(2)} aria-label="Editar administrador">Editar</Button></div><dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-muted">Nome completo</dt><dd className="font-semibold">{form.administrador.nome}</dd></div><div><dt className="text-muted">E-mail</dt><dd className="font-semibold">{form.administrador.email}</dd></div><div><dt className="text-muted">Perfil</dt><dd className="font-semibold">Administrador</dd></div><div><dt className="text-muted">Convite</dt><dd className="font-semibold">{solicitarConvite ? "Solicitar após o cadastro" : "Não solicitado"}</dd></div></dl></section>
              <p className="rounded-control bg-subtle p-3 text-sm text-muted">{solicitarConvite
                ? `A conta ficará pendente de ativação. Ao criar a empresa, você confirma a solicitação do convite para ${form.administrador.email}. O envio será processado automaticamente.`
                : "A conta ficará pendente de ativação. Nenhum convite será enviado por este cadastro."}</p>
            </>}
          </div>
          {error && <p role="alert" className="mt-5 text-sm text-danger">{error}</p>}
          <div className="mt-8 flex flex-wrap justify-between gap-3 border-t border-line pt-5">
            {step === 0 ? <Button type="button" variant="secondary" disabled={busy} onClick={requestCancel}>Cancelar</Button> :
              <Button type="button" variant="secondary" disabled={busy} onClick={() => go(step - 1)}>Voltar</Button>}
            {step < 3 ? <Button type="button" disabled={busy} onClick={goToNextStep}>Continuar</Button> :
              <Button ref={confirmButton} type="submit" loading={busy} onClick={() => { confirmationRequested.current = true; }}>Criar empresa</Button>}
          </div>
        </form>
      </Card>
      <div className="lg:hidden"><Summary form={form} solicitarConvite={solicitarConvite} /></div><div className="hidden lg:block"><Summary form={form} solicitarConvite={solicitarConvite} /></div>
    </div>
    <Dialog open={discardOpen} onOpenChange={setDiscardOpen}>
      <DialogContent><DialogHeader><DialogTitle>Descartar cadastro?</DialogTitle><DialogDescription>Os dados preenchidos serão perdidos se você sair agora.</DialogDescription></DialogHeader>
        <DialogFooter><Button type="button" variant="secondary" onClick={() => setDiscardOpen(false)}>Continuar editando</Button><Button type="button" variant="destructive" onClick={() => { setDiscardOpen(false); router.push(returnHref); }}>Descartar rascunho</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
