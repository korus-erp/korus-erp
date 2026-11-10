"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { AcaoAcessoOperacional, Operacional } from "../model/operacional";
import {
  alterarAcessoOperacional,
  OperacionalRequestError,
} from "../services/operacionais-http";
import { mensagemOperacional } from "../services/operacionais-feedback";

export function OperacionalAccess({
  empresaId,
  filialId,
  usuario,
  acao,
  onClose,
  onChanged,
}: {
  empresaId: string;
  filialId: string;
  usuario: Operacional;
  acao: AcaoAcessoOperacional;
  onClose: () => void;
  onChanged: (usuario: Operacional) => void;
}) {
  const router = useRouter();
  const [justificativa, setJustificativa] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const guard = useRef(false);
  const bloqueio = acao === "bloquear";
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (guard.current || needsRefresh || !justificativa.trim()) return;
    guard.current = true;
    setBusy(true);
    setError(null);
    try {
      onChanged(
        await alterarAcessoOperacional(
          empresaId,
          filialId,
          usuario.id,
          acao,
          justificativa,
        ),
      );
    } catch (cause) {
      setError(mensagemOperacional(cause, "access", router));
      if (
        !(cause instanceof OperacionalRequestError) ||
        cause.kind === "conflict" ||
        cause.kind === "unavailable"
      )
        setNeedsRefresh(true);
    } finally {
      guard.current = false;
      setBusy(false);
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
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <form onSubmit={submit} aria-busy={busy || undefined}>
          <DialogHeader>
            <DialogTitle>
              {bloqueio ? "Bloquear usuário" : "Desbloquear usuário"}
            </DialogTitle>
            <DialogDescription>
              {usuario.nome} · {usuario.email}.{" "}
              {bloqueio
                ? "O acesso será bloqueado e as sessões atuais serão encerradas."
                : "O usuário poderá entrar novamente se estiver habilitado. As sessões anteriores não serão restauradas."}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="operacional-acesso-justificativa">
                Justificativa *
              </Label>
              <Textarea
                id="operacional-acesso-justificativa"
                required
                value={justificativa}
                disabled={busy}
                onChange={(event) => setJustificativa(event.target.value)}
                aria-describedby={error ? "operacional-acesso-erro" : undefined}
              />
            </div>
            {error && (
              <p
                id="operacional-acesso-erro"
                role="alert"
                className="text-sm text-danger"
              >
                {error}
              </p>
            )}
            {needsRefresh && (
              <p className="text-sm text-muted">
                Feche esta confirmação e atualize os dados do usuário antes de
                tentar novamente.
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              Cancelar
            </Button>
            <Button
              type="submit"
              variant={bloqueio ? "destructive" : "primary"}
              loading={busy}
              disabled={!justificativa.trim() || needsRefresh}
            >
              {bloqueio ? "Confirmar bloqueio" : "Confirmar desbloqueio"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
