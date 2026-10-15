"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createLatestRequest } from "../model/latest-request";
import { companyPatch, firstInvalidCompanyField, normalizeAdminEmail, normalizeAdminName, normalizeCadastro, normalizeCnpj, normalizeCompany, type CadastroEmpresa, type EmpresaFields } from "../model/empresa-cadastro";
import type { EmpresaListItem } from "../model/empresa-list-item";
import { empresasService } from "../services";
import { EmpresasRequestError } from "../services/http-empresas-service";

type Mode = { type: "create" } | { type: "details"; id: string };
const emptyForm: CadastroEmpresa = {
  razaoSocial: "", nomeFantasia: "", cnpj: "",
  primeiraFilial: { nome: "", cnpj: "", endereco: "", contato: "" },
  administrador: { nome: "", email: "" },
};

function requestMessage(error: unknown, creating = false): string {
  if (!(error instanceof EmpresasRequestError)) return "Não foi possível concluir a operação. Tente novamente.";
  switch (error.kind) {
    case "invalid-request": return "Confira os campos informados. Os dados foram mantidos para correção.";
    case "conflict": return creating
      ? "CNPJ ou e-mail já cadastrado, ou CNPJ incompatível com os das filiais existentes."
      : "CNPJ já cadastrado ou incompatível com os CNPJs das filiais existentes.";
    case "not-found": return "Empresa não encontrada. Atualize a lista.";
    case "forbidden": return "Seu perfil não permite esta operação.";
    default: return "Serviço indisponível. Tente novamente em instantes.";
  }
}

function FormField({ id, label, value, onChange, disabled, invalid, help, errorMessage, type = "text", autoComplete, maxLength }: {
  id: string; label: string; value: string; onChange: (value: string) => void;
  disabled: boolean; invalid?: boolean; help?: string; errorMessage?: string;
  type?: "text" | "email"; autoComplete?: string; maxLength?: number;
}) {
  return <div className="space-y-2">
    <Label htmlFor={id}>{label}</Label>
    <Input id={id} type={type} autoComplete={autoComplete} maxLength={maxLength} value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled}
      required aria-invalid={invalid || undefined} aria-describedby={invalid ? `${id}-error` : help ? `${id}-help` : undefined} />
    {help && <p id={`${id}-help`} className="text-xs text-muted">{help}</p>}
    {invalid && <p id={`${id}-error`} className="text-xs text-danger" role="alert">{errorMessage ?? (label === "CNPJ" ? "Informe um CNPJ válido." : "Campo obrigatório.")}</p>}
  </div>;
}

const dateFormatter = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });

export function EmpresaCadastroDialog({ mode, onClose, onChanged, onManageAdministradores }: {
  mode: Mode; onClose: () => void; onChanged: () => void;
  onManageAdministradores?: (empresa: EmpresaListItem) => void;
}) {
  const router = useRouter();
  const [details, setDetails] = useState<EmpresaListItem | null>(null);
  const [loading, setLoading] = useState(mode.type === "details");
  const [notFound, setNotFound] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<CadastroEmpresa>(emptyForm);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const lock = useRef(false);
  const latest = useRef(createLatestRequest());

  useEffect(() => {
    if (mode.type === "create") return;
    const id = mode.id;
    const controller = new AbortController();
    const gate = latest.current;
    const isCurrent = gate.begin();
    empresasService.get(id, controller.signal).then(
      (data) => {
        if (!isCurrent()) return;
        setDetails(data);
        setForm({ ...emptyForm, razaoSocial: data.razaoSocial, nomeFantasia: data.nomeFantasia, cnpj: data.cnpj });
        setEditing(false); setLoading(false);
      },
      (cause: unknown) => {
        if (!isCurrent()) return;
        if (cause instanceof EmpresasRequestError && cause.kind === "unauthenticated") router.replace("/login");
        else if (cause instanceof EmpresasRequestError && cause.kind === "not-found") setNotFound(true);
        else setError(requestMessage(cause));
        setLoading(false);
      },
    );
    return () => { gate.invalidate(); controller.abort(); };
  }, [mode, retry, router]);

  function close() {
    if (lock.current) return;
    latest.current.invalidate();
    setError(null); setEditing(false); onClose();
  }

  function reloadDetails() {
    setLoading(true); setDetails(null); setNotFound(false); setError(null);
    setRetry((value) => value + 1);
  }

  function setCompany(key: keyof EmpresaFields, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function setBranch(key: keyof CadastroEmpresa["primeiraFilial"], value: string) {
    setForm((current) => ({ ...current, primeiraFilial: { ...current.primeiraFilial, [key]: value } }));
  }

  function setAdministrator(key: keyof CadastroEmpresa["administrador"], value: string) {
    setForm((current) => ({ ...current, administrador: { ...current.administrador, [key]: value } }));
  }

  const creating = mode?.type === "create";
  const valid = creating ? normalizeCadastro(form) : normalizeCompany({ razaoSocial: form.razaoSocial, nomeFantasia: form.nomeFantasia, cnpj: form.cnpj });
  const patch = details ? companyPatch(details, form) : null;
  const changed = !!patch && Object.keys(patch).length > 0;
  const companyCnpj = normalizeCnpj(form.cnpj);
  const branchCnpj = normalizeCnpj(form.primeiraFilial.cnpj);
  const differentRoot = !!companyCnpj && !!branchCnpj && companyCnpj.slice(0, 8) !== branchCnpj.slice(0, 8);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    setTouched(true);
    if (!valid) {
      const firstInvalid = firstInvalidCompanyField(form, creating);
      if (firstInvalid) document.getElementById(firstInvalid)?.focus();
      return;
    }
    if (!creating && (!details || !changed)) return;
    lock.current = true; setBusy(true); setError(null);
    try {
      if (creating) await empresasService.create(normalizeCadastro(form)!);
      else await empresasService.edit(details!.id, patch!);
      onChanged();
      if (creating) closeAfterSuccess();
      else {
        setEditing(false);
        reloadDetails();
      }
    } catch (cause) {
      if (cause instanceof EmpresasRequestError && cause.kind === "unauthenticated") router.replace("/login");
      else setError(requestMessage(cause, creating));
    } finally { lock.current = false; setBusy(false); }
  }

  function closeAfterSuccess() { onClose(); }

  return <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>{creating ? "Nova empresa" : editing ? "Editar empresa" : "Detalhes da empresa"}</DialogTitle>
        <DialogDescription>{creating
          ? "Empresa, primeira filial e primeiro administrador serão cadastrados na mesma operação. O cadastro não envia convite nem ativa a conta."
          : editing ? "Altere apenas os dados cadastrais da empresa. O status é administrado pelas ações de bloqueio."
          : "Cadastro administrativo retornado pelo sistema."}</DialogDescription>
      </DialogHeader>
      {!creating && loading && <DialogBody><p role="status" className="text-sm text-muted">Carregando empresa…</p></DialogBody>}
      {!creating && !loading && notFound && <DialogBody><p role="alert" className="text-sm text-danger">Empresa não encontrada. Atualize a lista.</p></DialogBody>}
      {!creating && !loading && !notFound && error && !details && <DialogBody>
        <p role="alert" className="text-sm text-danger">{error}</p>
        <Button className="mt-4" onClick={reloadDetails} variant="secondary">Tentar novamente</Button>
      </DialogBody>}
      {!creating && !loading && !editing && details && <>
        <DialogBody>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div><dt className="text-muted">Razão social</dt><dd className="font-medium">{details.razaoSocial}</dd></div>
            <div><dt className="text-muted">Nome fantasia</dt><dd className="font-medium">{details.nomeFantasia}</dd></div>
            <div><dt className="text-muted">CNPJ</dt><dd className="font-medium">{details.cnpj}</dd></div>
            <div><dt className="text-muted">Status</dt><dd><Badge tone={details.status === "ATIVA" ? "success" : "danger"}>{details.status === "ATIVA" ? "Ativa" : "Bloqueada"}</Badge></dd></div>
            <div><dt className="text-muted">Cadastro</dt><dd>{dateFormatter.format(new Date(details.createdAt))}</dd></div>
            <div><dt className="text-muted">Última atualização</dt><dd>{dateFormatter.format(new Date(details.updatedAt))}</dd></div>
          </dl>
        </DialogBody>
        <DialogFooter><Button onClick={close} variant="secondary">Fechar</Button>
          {onManageAdministradores && <Button onClick={() => onManageAdministradores(details)} variant="secondary">Administradores</Button>}
          <Button onClick={() => { setEditing(true); setTouched(false); setError(null); }}>Editar cadastro</Button></DialogFooter>
      </>}
      {(creating || (editing && details)) && <form noValidate aria-busy={busy || undefined} onSubmit={(event) => void submit(event)}>
        <DialogBody className="space-y-5">
          <section className="space-y-4" aria-labelledby="dados-empresa-title">
            <h3 id="dados-empresa-title" className="font-semibold">Dados da empresa</h3>
            <FormField id="empresa-razao" label="Razão social" value={form.razaoSocial} onChange={(value) => setCompany("razaoSocial", value)} disabled={busy} invalid={touched && !form.razaoSocial.trim()} />
            <FormField id="empresa-fantasia" label="Nome fantasia" value={form.nomeFantasia} onChange={(value) => setCompany("nomeFantasia", value)} disabled={busy} invalid={touched && !form.nomeFantasia.trim()} />
            <FormField id="empresa-cnpj-edit" label="CNPJ" value={form.cnpj} onChange={(value) => setCompany("cnpj", value)} disabled={busy} invalid={touched && !companyCnpj} help="Aceita CNPJ numérico ou alfanumérico válido." />
          </section>
          {creating && <section className="space-y-4 border-t border-line pt-5" aria-labelledby="primeira-filial-title">
            <h3 id="primeira-filial-title" className="font-semibold">Dados da primeira filial</h3>
            <p className="text-xs text-muted">Use o mesmo CNPJ da empresa ou outro CNPJ válido com os oito primeiros caracteres iguais.</p>
            <FormField id="filial-nome" label="Nome da filial" value={form.primeiraFilial.nome} onChange={(value) => setBranch("nome", value)} disabled={busy} invalid={touched && !form.primeiraFilial.nome.trim()} />
            <FormField id="filial-cnpj" label="CNPJ" value={form.primeiraFilial.cnpj} onChange={(value) => setBranch("cnpj", value)} disabled={busy}
              invalid={touched && (!branchCnpj || differentRoot)}
              errorMessage={differentRoot ? "A raiz do CNPJ da filial deve ser igual à da empresa." : undefined} />
            <FormField id="filial-endereco" label="Endereço" value={form.primeiraFilial.endereco} onChange={(value) => setBranch("endereco", value)} disabled={busy} invalid={touched && !form.primeiraFilial.endereco.trim()} />
            <FormField id="filial-contato" label="Contato" value={form.primeiraFilial.contato} onChange={(value) => setBranch("contato", value)} disabled={busy} invalid={touched && !form.primeiraFilial.contato.trim()} />
          </section>}
          {creating && <section className="space-y-4 border-t border-line pt-5" aria-labelledby="primeiro-administrador-title">
            <h3 id="primeiro-administrador-title" className="font-semibold">Primeiro administrador</h3>
            <FormField id="administrador-nome" label="Nome do administrador" value={form.administrador.nome} onChange={(value) => setAdministrator("nome", value)} disabled={busy}
              invalid={touched && !normalizeAdminName(form.administrador.nome)} autoComplete="name"
              errorMessage="Informe um nome de até 200 caracteres." />
            <FormField id="administrador-email" label="E-mail do administrador" value={form.administrador.email} onChange={(value) => setAdministrator("email", value)} disabled={busy}
              invalid={touched && !normalizeAdminEmail(form.administrador.email)} maxLength={254} type="email" autoComplete="email"
              errorMessage="Informe um e-mail válido de até 254 caracteres." />
          </section>}
          {!creating && !changed && <p className="text-sm text-muted">Nenhuma alteração para salvar.</p>}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </DialogBody>
        <DialogFooter>
          <Button onClick={() => { if (creating) close(); else { setEditing(false); setError(null); setForm({ ...emptyForm, razaoSocial: details!.razaoSocial, nomeFantasia: details!.nomeFantasia, cnpj: details!.cnpj }); } }} disabled={busy} variant="secondary">Cancelar</Button>
          <Button type="submit" loading={busy} disabled={busy || (!creating && !!valid && !changed)}>{creating ? "Cadastrar empresa" : "Salvar alterações"}</Button>
        </DialogFooter>
      </form>}
    </DialogContent>
  </Dialog>;
}
