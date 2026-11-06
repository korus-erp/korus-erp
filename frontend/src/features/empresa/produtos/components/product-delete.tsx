"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Produto } from "../model/produto";
import { catalogoMutationMessage, excluirProduto } from "../services/catalogo-actions-service";
import { CatalogoRequestError } from "../services/catalogo-service";

export function ProductDelete({ empresaId, filialId, produto, onClose, onDeleted }: {
  empresaId: string; filialId: string; produto: Produto; onClose: () => void; onDeleted: () => void;
}) {
  const notify = useToast();
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useFeedbackState<string | null>(null, "error");
  const guard = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  async function remove() {
    if (guard.current) return;
    guard.current = true; setSaving(true); setError(null);
    try {
      await excluirProduto(empresaId, filialId, produto.id);
      onDeleted();
    } catch (error) {
      if (error instanceof CatalogoRequestError && error.kind === "unauthenticated") { notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar esta operação." }); router.replace("/login"); }
      else setError(error instanceof CatalogoRequestError && error.kind === "conflict"
        ? "Não foi possível excluir. O produto pode ter estoque ou unidades pendentes. Atualize a consulta antes de tentar novamente."
        : catalogoMutationMessage(error));
    } finally { guard.current = false; setSaving(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !guard.current) onClose(); }}>
    <DialogContent aria-busy={saving}
      onOpenAutoFocus={() => { if (document.activeElement instanceof HTMLElement) returnFocus.current = document.activeElement; }}
      onCloseAutoFocus={(event) => {
        if (!returnFocus.current?.isConnected) { event.preventDefault(); document.getElementById("products-title")?.focus(); }
      }}>
      <DialogHeader><DialogTitle>Excluir produto</DialogTitle>
        <DialogDescription>Excluir “{produto.nome}” do catálogo desta filial? O histórico será preservado. A operação será recusada se houver estoque ou unidades pendentes.</DialogDescription>
      </DialogHeader>
      <DialogBody><p className="text-sm text-muted">Esta exclusão é lógica e não possui desfazer neste fluxo.</p>
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      </DialogBody>
      <DialogFooter><Button variant="ghost" disabled={saving} onClick={onClose}>Cancelar</Button>
        <Button disabled={saving} onClick={remove}>{saving ? "Excluindo…" : "Confirmar exclusão"}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
