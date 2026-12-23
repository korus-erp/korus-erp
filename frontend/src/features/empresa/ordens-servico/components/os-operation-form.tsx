import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { ComandoOs } from "../model/operacao";

export type PrepararOperacao = (comando: ComandoOs, titulo: string, efeito: string, resumo?: string, onConfirmed?: () => void) => void;
export const selectClass = "min-h-11 w-full cursor-pointer rounded-control border border-line bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-interactive disabled:cursor-not-allowed";
export function OperationForm({ children, disabled, submitDisabled = false, action, onReview }: { children?: ReactNode; disabled: boolean; submitDisabled?: boolean; action: string; onReview: () => void }) {
  return <form onSubmit={event => { event.preventDefault(); if (!disabled && !submitDisabled) onReview(); }}>
    <fieldset disabled={disabled} className="space-y-3 disabled:opacity-70">
      {children}<Button type="submit" disabled={submitDisabled} className="min-h-11">{action}</Button>
    </fieldset>
  </form>;
}
