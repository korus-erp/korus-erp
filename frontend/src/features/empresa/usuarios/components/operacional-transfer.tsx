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
import type { FilialAtiva } from "../../shell/model/filial-context";
import type { Operacional } from "../model/operacional";
import {
  consultarOperacional,
  transferirOperacional,
} from "../services/operacionais-http";
import { mensagemOperacional } from "../services/operacionais-feedback";

export function OperacionalTransfer({
  empresaId,
  filialId,
  filiais,
  usuario,
  onClose,
  onTransferred,
}: {
  empresaId: string;
  filialId: string;
  filiais: readonly FilialAtiva[];
  usuario: Operacional;
  onClose: () => void;
  onTransferred: (usuario: Operacional) => void;
}) {
  const router = useRouter();
  const [current, setCurrent] = useState(usuario);
  const [destinoId, setDestinoId] = useState("");
  const [busy, setBusy] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const guard = useRef(false);
  const destinos = filiais.filter((f) => f.id !== current.filialId);
  const destino = destinos.find((f) => f.id === destinoId);
  async function refresh() {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    try {
      setCurrent(await consultarOperacional(empresaId, filialId, current.id));
      setNeedsRefresh(false);
      setError(null);
    } catch (e) {
      setError(mensagemOperacional(e, "transfer", router));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!destino || guard.current || needsRefresh) return;
    guard.current = true;
    setBusy(true);
    setError(null);
    try {
      onTransferred(
        await transferirOperacional(empresaId, filialId, current, destino.id),
      );
    } catch (e) {
      setError(mensagemOperacional(e, "transfer", router));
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
        className="max-w-[600px]"
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <form onSubmit={submit} aria-busy={busy || undefined}>
          <DialogHeader className="border-0 pb-0">
            <DialogTitle className="text-[28px]">
              Transferir de filial
            </DialogTitle>
            <DialogDescription>
              Confirme o novo vínculo de {current.nome}.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-5">
            <div className="space-y-2 rounded-control border border-line bg-subtle p-4">
              <p className="break-words font-semibold">{current.nome}</p>
              <p className="break-all text-sm text-muted">{current.email}</p>
              <p className="text-sm">
                Filial atual:{" "}
                {filiais.find((f) => f.id === current.filialId)?.nome ??
                  "Filial indisponível"}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="operacional-destino">Filial de destino *</Label>
              <select
                className="min-h-11 w-full cursor-pointer rounded-control border border-line bg-surface px-3 text-sm disabled:cursor-not-allowed"
                id="operacional-destino"
                value={destinoId}
                onChange={(e) => setDestinoId(e.target.value)}
                disabled={busy || !destinos.length}
                aria-describedby="operacional-destino-help"
              >
                <option value="">Selecione uma filial</option>
                {destinos.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.nome}
                  </option>
                ))}
              </select>
              <p id="operacional-destino-help" className="text-xs text-muted">
                {destinos.length
                  ? "Apenas filiais ativas da sua empresa, diferentes da atual."
                  : "Não há filial de destino disponível."}
              </p>
            </div>
            <p className="rounded-control border border-line bg-warning-soft p-4 text-[13px] leading-5">
              Ao confirmar, todas as sessões atuais deste usuário serão
              encerradas. Ele precisará entrar novamente
              {destino ? ` e ficará vinculado à filial ${destino.nome}` : ""}. O
              histórico da filial anterior será preservado.
            </p>
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            {needsRefresh && (
              <Button variant="secondary" disabled={busy} onClick={refresh}>
                Atualizar dados
              </Button>
            )}
          </DialogBody>
          <DialogFooter className="border-0 pt-0">
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              Cancelar
            </Button>
            <Button
              type="submit"
              loading={busy}
              disabled={!destino || needsRefresh}
            >
              Confirmar transferência
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
