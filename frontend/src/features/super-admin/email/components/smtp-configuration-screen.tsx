"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { SmtpConfiguration } from "../model/smtp-configuration";
import { smtpService, SmtpRequestError } from "../services/smtp-service";

export function SmtpConfigurationScreen() {
  const router = useRouter();
  const [form, setForm] = useState<SmtpConfiguration | null>(null);
  const [password, setPassword] = useState("");
  const [replacePassword, setReplacePassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const lock = useRef(false);

  function showError(cause: unknown) {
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
      if (!controller.signal.aborted) { setForm(data); setLoading(false); }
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
    lock.current = true; setLoading(true); setError(null); setSuccess(false);
    try { setForm(await smtpService.get()); setPassword(""); setReplacePassword(false); }
    catch (cause) { showError(cause); }
    finally { lock.current = false; setLoading(false); }
  }

  async function save() {
    if (!form || lock.current) return;
    lock.current = true; setBusy(true); setError(null); setSuccess(false);
    try {
      const saved = await smtpService.save({ SMTP_HOST: form.SMTP_HOST, SMTP_PORT: form.SMTP_PORT,
        SMTP_SECURE: form.SMTP_SECURE, SMTP_USER: form.SMTP_USER, SMTP_FROM: form.SMTP_FROM, versao: form.versao,
        ...(replacePassword ? { SMTP_PASSWORD: password } : {}) });
      setForm(saved); setPassword(""); setReplacePassword(false); setSuccess(true); setConfirm(false);
    } catch (cause) { showError(cause); setConfirm(false); }
    finally { lock.current = false; setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lock.current) { setError(null); setSuccess(false); setConfirm(true); }
  }

  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold text-ink">Configuração de e-mail</h1>
      <p className="mt-2 text-sm text-muted">Configuração global de envio da plataforma. Todos os Super Admins autorizados podem alterá-la.</p></header>
    {loading && <p role="status">Carregando configuração...</p>}
    {error && <p role="alert" className="text-danger">{error}</p>}
    {success && <p role="status" className="text-success">Configuração salva. Os próximos envios usarão os novos dados.</p>}
    {!loading && <Button variant="secondary" disabled={busy} onClick={() => void reload()}>Recarregar configuração</Button>}
    {form && !loading && <Card className="max-w-2xl p-6">
      <p className="mb-5 text-sm text-muted">{form.origem === "BANCO" ? "Configuração salva no banco." : "Valores atuais do ambiente. Salve para persistir a configuração criptografada no banco."}</p>
      <form onSubmit={submit} className="space-y-5" aria-busy={busy || undefined}>
        <fieldset disabled={busy} className="space-y-5">
          {([['SMTP_HOST', 'Servidor SMTP'], ['SMTP_PORT', 'Porta SMTP'], ['SMTP_FROM', 'E-mail remetente'], ['SMTP_USER', 'Usuário SMTP']] as const).map(([key, label]) =>
            <div key={key} className="space-y-2"><Label htmlFor={key}>{label}</Label>
              <Input id={key} value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })}
                required={key !== "SMTP_USER"} maxLength={254} type={key === "SMTP_FROM" ? "email" : key === "SMTP_PORT" ? "number" : "text"}
                min={key === "SMTP_PORT" ? 1 : undefined} max={key === "SMTP_PORT" ? 65535 : undefined} autoComplete="off" /></div>)}
          <label className="flex cursor-pointer items-center gap-3 text-sm"><input type="checkbox" checked={form.SMTP_SECURE}
            onChange={(event) => setForm({ ...form, SMTP_SECURE: event.target.checked })} className="cursor-pointer accent-green-700 focus-visible:outline-2 focus-visible:outline-primary" />Usar TLS direto (SMTP_SECURE)</label>
          <p className="text-sm text-muted">Use TLS direto na porta 465. Para STARTTLS, normalmente na porta 587, desmarque esta opção. Conexões externas continuam exigindo TLS.</p>
          <p className="text-sm text-muted">Senha: {form.senhaConfigurada ? "configurada; o valor não é exibido" : "não configurada"}.</p>
          <label className="flex cursor-pointer items-center gap-3 text-sm"><input type="checkbox" checked={replacePassword}
            onChange={(event) => { setReplacePassword(event.target.checked); setPassword(""); }} className="cursor-pointer accent-green-700 focus-visible:outline-2 focus-visible:outline-primary" />Substituir ou remover senha SMTP</label>
          {replacePassword && <div className="space-y-2"><Label htmlFor="SMTP_PASSWORD">Nova senha SMTP</Label>
            <Input id="SMTP_PASSWORD" type="password" value={password} onChange={(event) => setPassword(event.target.value)} maxLength={2048} autoComplete="new-password" aria-describedby="smtp-password-help" />
            <p id="smtp-password-help" className="text-sm text-muted">Deixe em branco para remover a senha; nesse caso, limpe também o usuário SMTP.</p></div>}
        </fieldset>
        <Button type="submit" loading={busy}>Salvar configuração</Button>
      </form>
    </Card>}
    <Dialog open={confirm} onOpenChange={(open) => { if (!busy) setConfirm(open); }}>
      <DialogContent><DialogHeader><DialogTitle>Alterar envio de e-mails?</DialogTitle>
        <DialogDescription>Os próximos envios da plataforma usarão {form?.SMTP_HOST}:{form?.SMTP_PORT}, com remetente {form?.SMTP_FROM}. Mensagens já em andamento podem terminar com a configuração anterior.</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="secondary" disabled={busy} onClick={() => setConfirm(false)}>Cancelar</Button><Button loading={busy} onClick={() => void save()}>Confirmar alteração</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
