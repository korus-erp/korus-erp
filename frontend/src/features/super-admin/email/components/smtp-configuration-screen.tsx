"use client";

import { useToast } from "@/components/ui/toast";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { SmtpConfiguration } from "../model/smtp-configuration";
import { smtpService, SmtpRequestError } from "../services/smtp-service";

export function SmtpConfigurationScreen() {
  const notify = useToast();
  const router = useRouter();
  const [form, setForm] = useState<SmtpConfiguration | null>(null);
  const [saved, setSaved] = useState<SmtpConfiguration | null>(null);
  const [recipient, setRecipient] = useState("");
  const [confirmTest, setConfirmTest] = useState(false);
  const [testAccepted, setTestAccepted] = useState(false);
  const [password, setPassword] = useState("");
  const [replacePassword, setReplacePassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [success, setSuccess] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const lock = useRef(false);

  function updateValidity(input: HTMLInputElement) {
    const validity = input.validity;
    const message = validity.valueMissing ? "Preencha este campo."
      : validity.typeMismatch ? "Informe um e-mail válido."
        : validity.rangeUnderflow || validity.rangeOverflow || validity.stepMismatch || validity.badInput
          ? "Informe uma porta inteira entre 1 e 65535."
          : validity.tooLong ? `Use no máximo ${input.maxLength} caracteres.` : "";
    setFieldErrors(previous => ({ ...previous, [input.id]: message }));
  }

  function fieldValidation(id: string) {
    return {
      "aria-invalid": Boolean(fieldErrors[id]) || undefined,
      "aria-describedby": fieldErrors[id] ? `${id}-error` : undefined,
      onInvalid: (event: FormEvent<HTMLInputElement>) => updateValidity(event.currentTarget),
    };
  }

  function fieldError(id: string) {
    return fieldErrors[id] && <p id={`${id}-error`} className="text-sm text-danger">{fieldErrors[id]}</p>;
  }

  function showError(cause: unknown) {
    notify({ type: "error", title: "Não foi possível concluir", message: "Confira a explicação na configuração de e-mail." });
    if (cause instanceof SmtpRequestError && cause.status === 401) router.replace("/login");
    setError(cause instanceof SmtpRequestError && cause.status === 409
      ? "Outro Super Admin alterou a configuração. Recarregue os dados antes de salvar."
      : cause instanceof SmtpRequestError && cause.status === 403
        ? "Seu perfil não permite acessar esta configuração."
        : cause instanceof SmtpRequestError && cause.status === 400
          ? "Confira os campos, a porta, a autenticação e o destino SMTP. Os dados foram mantidos."
          : "Não foi possível acessar a configuração. Confira a conexão e a configuração de criptografia do servidor.");
  }

  useEffect(() => {
    const controller = new AbortController();
    void smtpService.get(controller.signal).then((data) => {
      if (!controller.signal.aborted) { setForm(data); setSaved(data); setLoading(false); }
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) {
        if (cause instanceof SmtpRequestError && cause.status === 401) router.replace("/login");
        setError("Não foi possível carregar a configuração de e-mail."); setLoading(false);
      }
    });
    return () => controller.abort();
  }, [router]);

  async function reload() {
    if (lock.current) return;
    lock.current = true; setLoading(true); setError(null); setSuccess(false); setTestAccepted(false);
    try { const data = await smtpService.get(); setForm(data); setSaved(data); setPassword(""); setReplacePassword(false); setFieldErrors({}); }
    catch (cause) { showError(cause); }
    finally { lock.current = false; setLoading(false); }
  }

  async function save() {
    if (!form || lock.current) return;
    lock.current = true; setBusy(true); setError(null); setSuccess(false); setTestAccepted(false);
    try {
      const saved = await smtpService.save({ SMTP_HOST: form.SMTP_HOST, SMTP_PORT: form.SMTP_PORT,
        SMTP_SECURE: form.SMTP_SECURE, SMTP_USER: form.SMTP_USER, SMTP_FROM: form.SMTP_FROM, versao: form.versao,
        ...(replacePassword ? { SMTP_PASSWORD: password } : {}) });
      setForm(saved); setSaved(saved); setPassword(""); setReplacePassword(false); setSuccess(true); notify({ type: "success", title: "Configuração salva", message: "Os próximos envios usarão os novos dados." }); setConfirm(false);
    } catch (cause) { showError(cause); setConfirm(false); }
    finally { lock.current = false; setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lock.current) { setError(null); setSuccess(false); setConfirm(true); }
  }

  const dirty = replacePassword || Boolean(form && saved &&
    (["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_FROM"] as const).some((field) => form[field] !== saved[field]));
  const canTest = saved?.origem === "BANCO" && !dirty;

  async function sendTest() {
    if (!saved || !canTest || lock.current) return;
    lock.current = true; setBusy(true); setError(null); setSuccess(false); setTestAccepted(false);
    try { await smtpService.test(recipient.trim(), saved.versao); setTestAccepted(true); notify({ type: "success", title: "Teste aceito pelo servidor SMTP", message: "O aceite não garante a entrega final. Confira a caixa de entrada e o spam." }); }
    catch (cause) {
      if (cause instanceof SmtpRequestError && [401, 403, 409].includes(cause.status)) showError(cause);
      else { notify({ type: "error", title: "Teste não confirmado", message: "Confira o destinatário e a explicação na tela." }); setError(cause instanceof SmtpRequestError && cause.status === 429
        ? "Limite de testes atingido. Aguarde: 1 teste por minuto por Super Admin e 10 por hora na plataforma."
        : "Não foi possível confirmar o envio de teste. Confira o destinatário e a configuração. Consulte a caixa de entrada antes de tentar novamente, pois o e-mail pode ter sido aceito."); }
    } finally { lock.current = false; setBusy(false); setConfirmTest(false); }
  }

  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold text-ink">Configuração de e-mail</h1>
      <p className="mt-2 text-sm text-muted">Configuração global de envio da plataforma. Todos os Super Admins autorizados podem alterá-la.</p></header>
    {loading && <p role="status">Carregando configuração...</p>}
    {error && <p role="alert" className="text-danger">{error}</p>}
    {success && <p role="status" className="text-success">Configuração salva. Os próximos envios usarão os novos dados.</p>}
    {testAccepted && <p role="status" className="text-success">O servidor SMTP aceitou o e-mail de teste. Confira a caixa de entrada e o spam; o aceite não garante a entrega final.</p>}
    {!loading && <Button variant="secondary" disabled={busy} onClick={() => void reload()}>Recarregar configuração</Button>}
    {form && !loading && <Card className="max-w-2xl p-6">
      <p className="mb-5 text-sm text-muted">{form.origem === "BANCO" ? "Configuração salva no banco." : "Valores atuais do ambiente. Salve para persistir a configuração criptografada no banco."}</p>
      <form onSubmit={submit} className="space-y-5" aria-busy={busy || undefined}>
        <fieldset disabled={busy} className="space-y-5">
          {([['SMTP_HOST', 'Servidor SMTP'], ['SMTP_PORT', 'Porta SMTP'], ['SMTP_FROM', 'E-mail remetente'], ['SMTP_USER', 'Usuário SMTP']] as const).map(([key, label]) =>
            <div key={key} className="space-y-2"><Label htmlFor={key}>{label}</Label>
              <Input id={key} {...fieldValidation(key)} value={form[key]} onChange={(event) => { setForm({ ...form, [key]: event.target.value }); if (fieldErrors[key]) updateValidity(event.currentTarget); }}
                required={key !== "SMTP_USER"} maxLength={254} type={key === "SMTP_FROM" ? "email" : key === "SMTP_PORT" ? "number" : "text"}
                min={key === "SMTP_PORT" ? 1 : undefined} max={key === "SMTP_PORT" ? 65535 : undefined} autoComplete="off" />{fieldError(key)}</div>)}
          <label className={`flex items-center gap-3 text-sm ${busy ? "cursor-not-allowed" : "cursor-pointer"}`}><Checkbox checked={form.SMTP_SECURE}
            onChange={(event) => setForm({ ...form, SMTP_SECURE: event.target.checked })} />Usar TLS direto (SMTP_SECURE)</label>
          <p className="text-sm text-muted">Use TLS direto na porta 465. Para STARTTLS, normalmente na porta 587, desmarque esta opção. Conexões externas continuam exigindo TLS.</p>
          <p className="text-sm text-muted">Senha: {form.senhaConfigurada ? "configurada; o valor não é exibido" : "não configurada"}.</p>
          <label className={`flex items-center gap-3 text-sm ${busy ? "cursor-not-allowed" : "cursor-pointer"}`}><Checkbox checked={replacePassword}
            onChange={(event) => { setReplacePassword(event.target.checked); setPassword(""); }} />Substituir ou remover senha SMTP</label>
          {replacePassword && <div className="space-y-2"><Label htmlFor="SMTP_PASSWORD">Nova senha SMTP</Label>
            <Input id="SMTP_PASSWORD" type="password" value={password} onChange={(event) => setPassword(event.target.value)} maxLength={2048} autoComplete="new-password" aria-describedby="smtp-password-help" />
            <p id="smtp-password-help" className="text-sm text-muted">Deixe em branco para remover a senha; nesse caso, limpe também o usuário SMTP.</p></div>}
        </fieldset>
        <Button type="submit" loading={busy}>Salvar configuração</Button>
      </form>
    </Card>}
    {form && !loading && <Card className="max-w-2xl space-y-4 p-6">
      <h2 className="text-lg font-semibold text-ink">Testar envio de e-mail</h2>
      <p className="text-sm text-muted">Envia uma mensagem de teste para um único destinatário usando a configuração salva. Limites: 1 teste por minuto por Super Admin e 10 por hora na plataforma, inclusive tentativas com falha.</p>
      {!canTest && <p className="text-sm text-muted">Salve a configuração e as alterações antes de testar.</p>}
      <form className="space-y-4" aria-busy={busy || undefined} onSubmit={(event) => {
        event.preventDefault(); if (canTest && !lock.current) { setError(null); setSuccess(false); setTestAccepted(false); setConfirmTest(true); }
      }}>
        <div className="space-y-2"><Label htmlFor="smtp-test-recipient">E-mail destinatário do teste</Label>
          <Input id="smtp-test-recipient" {...fieldValidation("smtp-test-recipient")} type="email" required maxLength={254} value={recipient}
            disabled={busy || !canTest} onChange={(event) => { setRecipient(event.target.value); if (fieldErrors["smtp-test-recipient"]) updateValidity(event.currentTarget); }} />{fieldError("smtp-test-recipient")}</div>
        <Button type="submit" disabled={busy || !canTest}>Enviar e-mail de teste</Button>
      </form>
    </Card>}
    <Dialog open={confirm} onOpenChange={(open) => { if (!busy) setConfirm(open); }}>
      <DialogContent><DialogHeader><DialogTitle>Alterar envio de e-mails?</DialogTitle>
        <DialogDescription>Os próximos envios da plataforma usarão {form?.SMTP_HOST}:{form?.SMTP_PORT}, com remetente {form?.SMTP_FROM}. Mensagens já em andamento podem terminar com a configuração anterior.</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>Cancelar</Button><Button loading={busy} onClick={() => void save()}>Confirmar alteração</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={confirmTest} onOpenChange={(open) => { if (!busy) setConfirmTest(open); }}>
      <DialogContent><DialogHeader><DialogTitle>Enviar e-mail de teste?</DialogTitle>
        <DialogDescription>Enviar uma mensagem para {recipient.trim()} usando a configuração salva de {saved?.SMTP_HOST}:{saved?.SMTP_PORT}, com remetente {saved?.SMTP_FROM}? A tentativa será contabilizada no limite de testes.</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="secondary" disabled={busy} onClick={() => setConfirmTest(false)}>Cancelar</Button>
          <Button loading={busy} onClick={() => void sendTest()}>Confirmar envio de teste</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
