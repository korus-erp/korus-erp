"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Produto } from "../model/produto";
import { normalizeUnidadeInput, situacaoUnidade, type UnidadesPage } from "../model/unidade-fisica";
import { catalogoMutationMessage, listarUnidades, registrarUnidade } from "../services/catalogo-actions-service";
import { CatalogoRequestError } from "../services/catalogo-service";

type View = { status: "loading" } | { status: "error"; message: string } | { status: "success"; page: UnidadesPage };

export function ProductUnits({ empresaId, filialId, produto, onClose }: {
  empresaId: string; filialId: string; produto: Produto; onClose: () => void;
}) {
  const notify = useToast();
  const router = useRouter();
  const [view, setView] = useState<View>({ status: "loading" });
  const [pagina, setPagina] = useState(1);
  const [reload, setReload] = useState(0);
  const [imeis, setImeis] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useFeedbackState<string | null>(null, "error");
  const [success, setSuccess] = useFeedbackState<string | null>(null, "success");
  const guard = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    listarUnidades(empresaId, filialId, produto.id, pagina, controller.signal).then(
      (page) => { if (!controller.signal.aborted) setView({ status: "success", page }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof CatalogoRequestError && error.kind === "unauthenticated") router.replace("/login");
        else setView({ status: "error", message: catalogoMutationMessage(error) });
      },
    );
    return () => controller.abort();
  }, [empresaId, filialId, produto.id, pagina, reload, router]);
  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (guard.current) return;
    const input = normalizeUnidadeInput({ produtoId: produto.id, imeis: imeis.trim() ? imeis.split(/\r?\n/) : [] });
    if (!input) { setError("Informe um IMEI válido de 15 dígitos por linha, sem repetições. O dígito verificador deve ser válido."); return; }
    setError(null); setSuccess(null); setConfirming(true);
  }
  async function save() {
    if (guard.current || !confirming) return;
    const input = normalizeUnidadeInput({ produtoId: produto.id, imeis: imeis.trim() ? imeis.split(/\r?\n/) : [] });
    if (!input) return;
    guard.current = true; setSaving(true); setError(null);
    try {
      const unidade = await registrarUnidade(empresaId, filialId, input);
      setSuccess(`Unidade ${unidade.id} registrada com sucesso.`);
      setImeis(""); setConfirming(false); setPagina(1); setView({ status: "loading" }); setReload((value) => value + 1);
    } catch (error) {
      if (error instanceof CatalogoRequestError && error.kind === "unauthenticated") { notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar esta operação." }); router.replace("/login"); }
      else setError(catalogoMutationMessage(error));
      setConfirming(false);
    } finally { guard.current = false; setSaving(false); }
  }
  function changePage(next: number) { setView({ status: "loading" }); setPagina(next); }
  return <Dialog open onOpenChange={(open) => { if (!open && !guard.current) onClose(); }}>
    <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-3xl">
      <DialogHeader><DialogTitle>Unidades de {produto.nome}</DialogTitle>
        <DialogDescription>Consulte e registre identidades de unidades na filial selecionada, com nenhum, um ou vários IMEIs. Cadastrar uma identidade não representa entrada no estoque; a situação depende da conferência e das movimentações confirmadas.</DialogDescription></DialogHeader>
      <DialogBody className="space-y-5">
        {view.status === "loading" && <LoadingState message="Carregando unidades…" />}
        {view.status === "error" && <ErrorState title="Não foi possível consultar as unidades" description={view.message} onRetry={() => { setView({ status: "loading" }); setReload((n) => n + 1); }} />}
        {view.status === "success" && (view.page.total === 0 ? <EmptyState title="Nenhuma unidade registrada" description="Registre uma unidade usando o formulário abaixo." /> : <>
          <Table><TableCaption className="sr-only">Unidades físicas do produto</TableCaption><TableHeader><TableRow><TableHead>Unidade</TableHead><TableHead>IMEIs</TableHead><TableHead>Situação</TableHead><TableHead>Cadastro</TableHead></TableRow></TableHeader>
            <TableBody>{view.page.itens.map((item) => <TableRow key={item.id}>
              <TableCell className="break-all font-mono text-xs">{item.id}</TableCell>
              <TableCell>{item.imeis.length ? <ul>{item.imeis.map((imei) => <li key={imei} className="font-mono">{imei}</li>)}</ul> : "Não informados"}</TableCell>
              <TableCell>{situacaoUnidade(item)}{item.localAtualId && <p className="break-all text-xs text-muted">Local: {item.localAtualId}</p>}</TableCell>
              <TableCell>{new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(item.createdAt))}</TableCell>
            </TableRow>)}</TableBody></Table>
          <nav className="flex items-center justify-between gap-2" aria-label="Paginação de unidades">
            <Button variant="ghost" disabled={pagina <= 1} onClick={() => changePage(pagina - 1)}>Anterior</Button>
            <span className="text-sm">Página {pagina} · {view.page.total} unidades</span>
            <Button variant="ghost" disabled={pagina * view.page.limite >= view.page.total} onClick={() => changePage(pagina + 1)}>Próxima</Button>
          </nav>
        </>)}
        {error && <p id="unit-form-error" role="alert" className="text-sm text-danger">{error}</p>}
        {success && <p role="status" className="text-sm text-success">{success}</p>}
        <form onSubmit={prepare} className="space-y-3" aria-busy={saving}>
          <Label htmlFor="unit-imeis">IMEIs (opcionais, um por linha)</Label>
          <Textarea id="unit-imeis" value={imeis} disabled={saving || confirming} aria-invalid={!!error} aria-describedby={`unit-imeis-help${error ? " unit-form-error" : ""}`} onChange={(e) => setImeis(e.target.value)} />
          <p id="unit-imeis-help" className="text-xs text-muted">Preserve os 15 dígitos, incluindo zeros iniciais. Deixe vazio para cadastrar sem IMEI. Não há edição ou exclusão de unidades neste fluxo.</p>
          {confirming ? <div className="space-y-3 rounded-control border border-line p-3">
            <p>Confirmar o registro de uma unidade de “{produto.nome}”{imeis.trim() ? " com os IMEIs informados" : " sem IMEI"}? Esta operação não possui desfazer.</p>
            <div className="flex gap-2"><Button type="button" disabled={saving} onClick={save}>{saving ? "Registrando…" : "Confirmar registro"}</Button>
              <Button type="button" variant="ghost" disabled={saving} onClick={() => setConfirming(false)}>Voltar ao formulário</Button></div>
          </div> : <Button type="submit" disabled={saving || view.status !== "success"}>Registrar unidade</Button>}
        </form>
      </DialogBody>
      <DialogFooter><Button type="button" variant="ghost" disabled={saving} onClick={onClose}>Fechar unidades</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
