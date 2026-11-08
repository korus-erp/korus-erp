"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { normalizarCadastro, type Operacional } from "../model/operacional";
import { mensagemOperacional } from "../services/operacionais-feedback";
import { salvarOperacional } from "../services/operacionais-http";

export function OperacionalEditor({
  empresaId,
  filialId,
  nomeFilial,
  usuario,
  onClose,
  onSaved,
}: {
  empresaId: string;
  filialId: string;
  nomeFilial: string;
  usuario: Operacional | null;
  onClose: () => void;
  onSaved: (usuario: Operacional, created: boolean) => void;
}) {
  const router = useRouter();
  const [nome, setNome] = useState(usuario?.nome ?? "");
  const [email, setEmail] = useState(usuario?.email ?? "");
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const guard = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const nomeError = !nome.trim() || nome.trim().length > 200;
  const emailError = !normalizarCadastro({ nome: "Nome válido", email });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (guard.current) return;
    const input = normalizarCadastro({ nome, email });
    if (!input) {
      setInvalid(true);
      (nomeError ? nameRef : emailRef).current?.focus();
      return;
    }
    guard.current = true;
    setSaving(true);
    setError(null);
    try {
      onSaved(
        await salvarOperacional(
          empresaId,
          filialId,
          usuario?.id ?? null,
          input,
        ),
        usuario === null,
      );
    } catch (e) {
      setError(mensagemOperacional(e, "save", router));
    } finally {
      guard.current = false;
      setSaving(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !guard.current) onClose();
      }}
    >
      <DialogContent
        className="max-w-[600px]"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          nameRef.current?.focus();
        }}
        onEscapeKeyDown={(e) => {
          if (saving) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (saving) e.preventDefault();
        }}
      >
        <form onSubmit={submit} noValidate aria-busy={saving || undefined}>
          <DialogHeader className="border-0 pb-0">
            <DialogTitle className="text-[28px] leading-tight">
              {usuario ? "Editar dados" : "Novo usuário"}
            </DialogTitle>
            <DialogDescription>
              {usuario
                ? `${usuario.nome} · Filial ${nomeFilial}`
                : `Cadastre um operacional na filial ${nomeFilial}.`}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-5">
            {!usuario && <Badge>Perfil Operacional</Badge>}
            <div className="space-y-2">
              <Label htmlFor="operacional-filial">Filial vinculada</Label>
              <Input
                id="operacional-filial"
                value={nomeFilial}
                readOnly
                className="min-h-11 bg-subtle"
              />
              <p className="text-xs text-muted">
                {usuario
                  ? "Use “Transferir de filial” para alterar o vínculo."
                  : "Para cadastrar em outra filial, altere a filial antes de iniciar."}
              </p>
            </div>
            <fieldset disabled={saving} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="operacional-nome">Nome *</Label>
                <Input
                  ref={nameRef}
                  className="min-h-11"
                  id="operacional-nome"
                  autoComplete="name"
                  maxLength={200}
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  aria-invalid={(invalid && nomeError) || undefined}
                  aria-describedby={
                    invalid && nomeError ? "operacional-nome-error" : undefined
                  }
                />
                {invalid && nomeError && (
                  <p
                    id="operacional-nome-error"
                    className="text-xs text-danger"
                  >
                    Informe o nome do usuário (até 200 caracteres).
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="operacional-email">E-mail *</Label>
                <Input
                  ref={emailRef}
                  className="min-h-11"
                  id="operacional-email"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={(invalid && !!emailError) || undefined}
                  aria-describedby={
                    invalid && emailError
                      ? "operacional-email-error"
                      : undefined
                  }
                />
                {invalid && emailError && (
                  <p
                    id="operacional-email-error"
                    className="text-xs text-danger"
                  >
                    Informe um e-mail válido.
                  </p>
                )}
              </div>
            </fieldset>
            <p className="rounded-control border border-line bg-subtle p-4 text-[13px] leading-5">
              {usuario
                ? "Somente nome e e-mail são editáveis. O perfil e a situação da conta são informações de consulta."
                : "O usuário será cadastrado com ativação pendente. Depois do cadastro, solicite o convite para que ele defina a senha."}
            </p>
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
          </DialogBody>
          <DialogFooter className="border-0 pt-0">
            <Button variant="secondary" disabled={saving} onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" loading={saving}>
              {usuario ? "Salvar alterações" : "Cadastrar usuário"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
