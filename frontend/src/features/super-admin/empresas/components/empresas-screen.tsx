"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import { Ban, LockOpen, MoreHorizontal, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogBody, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MaskedInput, formatMask } from "@/components/ui/masked-input";
import {
  Pagination, PaginationContent, PaginationItem, PaginationNext,
  PaginationPage, PaginationPrevious,
} from "@/components/ui/pagination";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import {
  Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  empresasSearchParams, getTotalPages, readEmpresasQuery,
  type EmpresaListItem, type EmpresaStatus, type EmpresasPage, type EmpresasQuery,
} from "../model/empresa-list-item";
import { createLatestRequest } from "../model/latest-request";
import { createStatusChangeLock, normalizeStatusJustification, type EmpresaStatusAction } from "../model/status-change";
import { empresasService } from "../services";
import { reloadEmpresasAfterStatusChange } from "../services/empresas-service";
import { EmpresasRequestError } from "../services/http-empresas-service";

type ViewState =
  | { status: "loading" }
  | { status: "success"; page: EmpresasPage }
  | { status: "error"; message: string }
  | { status: "forbidden" };

type PendingStatusChange = {
  id: string;
  nomeFantasia: string;
  action: EmpresaStatusAction;
};

function EmpresaStatusBadge({ status }: { status: EmpresaStatus }) {
  return status === "ATIVA" ? (
    <Badge tone="success">Ativa</Badge>
  ) : (
    <Badge tone="danger">Bloqueada</Badge>
  );
}

export function EmpresasScreen({ initialQuery }: { initialQuery: EmpresasQuery }) {
  const notify = useToast();
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  const [search, setSearch] = useState(initialQuery.busca);
  const [cnpj, setCnpj] = useState(initialQuery.cnpj);
  const [status, setStatus] = useState(initialQuery.status);
  const [retry, setRetry] = useState(0);
  const [view, setView] = useState<ViewState>({ status: "loading" });
  const [pendingChange, setPendingChange] = useState<PendingStatusChange | null>(null);
  const [operationBusy, setOperationBusy] = useState(false);
  const [operationError, setOperationError] = useFeedbackState<string | null>(null, "error");
  const [justificativa, setJustificativa] = useState("");
  const [justificativaTouched, setJustificativaTouched] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const latest = useRef(createLatestRequest());
  const statusLock = useRef(createStatusChangeLock());
  const activeQuery = useRef(query);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (window.sessionStorage.getItem("korus:empresa-criada") === "1") {
          window.sessionStorage.removeItem("korus:empresa-criada");
          setFeedback("Empresa, primeira filial e primeiro administrador cadastrados com sucesso. A conta do administrador está pendente de ativação; nenhum convite foi enviado.");
        }
      } catch { /* A lista permanece utilizável sem armazenamento de sessão. */ }
    });
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const restored = readEmpresasQuery(new URLSearchParams(window.location.search));
      latest.current.invalidate();
      activeQuery.current = restored;
      setView({ status: "loading" });
      setQuery(restored);
      setSearch(restored.busca);
      setCnpj(restored.cnpj);
      setStatus(restored.status);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const gate = latest.current;
    const isCurrent = gate.begin();
    empresasService.list(query, controller.signal).then(
      (page) => {
        if (isCurrent()) setView({ status: "success", page });
      },
      (error: unknown) => {
        if (!isCurrent()) return;
        if (error instanceof EmpresasRequestError && error.kind === "unauthenticated") {
          router.replace("/login");
          return;
        }
        if (error instanceof EmpresasRequestError && error.kind === "forbidden") {
          setView({ status: "forbidden" });
          return;
        }
        setView({
          status: "error",
          message: error instanceof EmpresasRequestError && error.kind === "invalid-query"
            ? "Confira os filtros informados e tente novamente."
            : "Não foi possível consultar as empresas. Tente novamente em instantes.",
        });
      },
    );
    return () => {
      gate.invalidate();
      controller.abort();
    };
  }, [query, retry, router]);

  function updateQuery(next: EmpresasQuery, replace = false) {
    if (empresasSearchParams(next).toString() === empresasSearchParams(activeQuery.current).toString()) return;
    latest.current.invalidate();
    setView({ status: "loading" });
    setQuery(next);
    activeQuery.current = next;
    const url = new URL(window.location.href);
    url.search = empresasSearchParams(next).toString();
    if (replace) window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
  }

  function navigate(next: EmpresasQuery) {
    if (statusLock.current.pending) return;
    updateQuery(next);
  }

  function submitFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (statusLock.current.pending) return;
    navigate({ ...query, busca: search, cnpj, status, pagina: 1 });
  }

  function closeDialog() {
    if (statusLock.current.pending) return;
    setPendingChange(null);
    setOperationError(null);
    setJustificativa("");
    setJustificativaTouched(false);
  }

  function requestStatusChange(company: EmpresaListItem) {
    if (statusLock.current.pending) return;
    setFeedback(null);
    setOperationError(null);
    setJustificativa("");
    setJustificativaTouched(false);
    setPendingChange({
      id: company.id,
      nomeFantasia: company.nomeFantasia,
      action: company.status === "ATIVA" ? "bloquear" : "desbloquear",
    });
  }

  async function confirmStatusChange() {
    const selected = pendingChange;
    const normalized = normalizeStatusJustification(justificativa);
    if (!selected || !normalized || !statusLock.current.acquire()) {
      setJustificativaTouched(true);
      return;
    }
    setOperationBusy(true);
    setOperationError(null);
    let changed = false;
    try {
      await empresasService.changeStatus(selected.id, selected.action, normalized);
      changed = true;
      notify({ type: "success", title: "Status atualizado", message: `Empresa ${selected.nomeFantasia} ${selected.action === "bloquear" ? "bloqueada" : "desbloqueada"} com sucesso.` });
      setFeedback(`Empresa ${selected.nomeFantasia} ${selected.action === "bloquear" ? "bloqueada" : "desbloqueada"} com sucesso.`);
      setPendingChange(null);
      setJustificativa("");
      setJustificativaTouched(false);
      setView({ status: "loading" });
      const requestedQuery = activeQuery.current;
      const isCurrent = latest.current.begin();
      const refreshed = await reloadEmpresasAfterStatusChange(
        empresasService.list,
        requestedQuery,
      );
      if (!isCurrent()) return;
      if (refreshed.query !== requestedQuery) {
        updateQuery(refreshed.query, true);
      } else {
        setView({ status: "success", page: refreshed.page });
      }
    } catch (error) {
      if (error instanceof EmpresasRequestError && error.kind === "unauthenticated") {
        notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar esta operação." });
        router.replace("/login");
      } else if (error instanceof EmpresasRequestError && error.kind === "forbidden") {
        notify({ type: "error", title: "Operação não autorizada", message: "Seu perfil não permite alterar esta empresa." });
        setPendingChange(null);
        setView({ status: "forbidden" });
      } else if (changed) {
        setView({
          status: "error",
          message: "A operação foi concluída, mas não foi possível atualizar a lista. Tente novamente.",
        });
      } else if (error instanceof EmpresasRequestError && error.kind === "conflict") {
        setOperationError("O estado da empresa pode ter mudado. Atualize os dados antes de tentar novamente.");
      } else if (error instanceof EmpresasRequestError && error.kind === "not-found") {
        setOperationError("Esta empresa não foi encontrada. Atualize os dados da lista.");
      } else if (error instanceof EmpresasRequestError && error.kind === "invalid-request") {
        setOperationError("Dados inválidos. Revise a justificativa ou atualize a lista.");
      } else {
        setOperationError("Não foi possível confirmar a operação. Atualize os dados antes de tentar novamente.");
      }
    } finally {
      statusLock.current.release();
      setOperationBusy(false);
    }
  }

  function refreshAfterOperationError() {
    closeDialog();
    setView({ status: "loading" });
    setRetry((value) => value + 1);
  }

  const page = view.status === "success" ? view.page : null;
  const normalizedJustificativa = normalizeStatusJustification(justificativa);
  const totalPages = page ? getTotalPages(page.total, page.limite) : 0;
  const firstPageButton = Math.max(1, Math.min(query.pagina - 2, totalPages - 4));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-[2rem]">Empresas</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Gerencie os cadastros e acessos da plataforma.
        </p>
        </div>
        <Link href={`/admin/empresas/nova?retorno=${encodeURIComponent(`/admin/empresas?${empresasSearchParams(query)}`)}`}
          className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-primary"><Plus aria-hidden="true" className="h-4 w-4" />Nova empresa</Link>
      </header>

      {feedback && (
        <p className="rounded-control border border-success bg-success-soft px-4 py-3 text-sm text-ink" role="status">
          {feedback}
        </p>
      )}

      <Card aria-busy={operationBusy || undefined} className="overflow-hidden">
        <form className="grid gap-4 border-b border-line p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(10rem,1fr)_auto_auto] sm:items-end sm:p-5" onSubmit={submitFilters}>
          <div className="space-y-2">
            <Label htmlFor="company-search">Empresa</Label>
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <Input id="company-search" className="pl-10" disabled={operationBusy} onChange={(event) => setSearch(event.target.value)} placeholder="Razão social ou nome fantasia" type="search" value={search} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="company-cnpj">CNPJ exato</Label>
            <MaskedInput id="company-cnpj" mask="cnpj" disabled={operationBusy} onChange={setCnpj} placeholder="CNPJ completo" value={cnpj} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="company-status">Status</Label>
            <select id="company-status" className="flex h-10 w-full cursor-pointer rounded-control border border-line bg-surface px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60" disabled={operationBusy} onChange={(event) => setStatus(event.target.value as EmpresaStatus | "")} value={status}>
              <option value="">Todos</option>
              <option value="ATIVA">Ativa</option>
              <option value="BLOQUEADA">Bloqueada</option>
            </select>
          </div>
          <Button disabled={operationBusy} type="submit">Buscar</Button>
          <Button disabled={operationBusy} type="button" variant="ghost" onClick={() => { setSearch(""); setCnpj(""); setStatus(""); navigate({ ...query, busca: "", cnpj: "", status: "", pagina: 1 }); }}>Limpar filtros</Button>
        </form>

        {view.status === "loading" && <LoadingState message="Carregando empresas…" />}
        {view.status === "error" && (
          <ErrorState description={view.message} onRetry={() => { setView({ status: "loading" }); setRetry((value) => value + 1); }} title="Não foi possível carregar as empresas" />
        )}
        {view.status === "forbidden" && (
          <section className="p-8" role="alert">
            <h2 className="text-lg font-semibold text-ink">Acesso negado</h2>
            <p className="mt-2 text-sm text-muted">Seu perfil não permite consultar empresas.</p>
          </section>
        )}
        {page && (
          page.itens.length === 0 ? (
            <div className="p-5 sm:p-8">
              <EmptyState
                title={page.total === 0 && !query.busca && !query.cnpj && !query.status ? "Nenhuma empresa cadastrada" : "Nenhuma empresa encontrada"}
                description={page.total > 0 ? "Esta página não possui resultados. Volte à página anterior." : "Revise os filtros ou tente uma busca diferente."}
              />
              {page.total > 0 && query.pagina > totalPages && (
                <Button className="mt-4" onClick={() => navigate({ ...query, pagina: 1 })} variant="secondary">
                  Voltar à primeira página
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="min-w-[54rem]">
                <TableCaption className="sr-only">Lista administrativa de empresas</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Empresa</TableHead>
                    <TableHead>CNPJ</TableHead>
                    <TableHead>Filiais</TableHead>
                    <TableHead>Administradores</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {page.itens.map((empresa) => (
                    <TableRow key={empresa.id}>
                      <TableCell>
                        <p className="font-semibold text-ink">{empresa.nomeFantasia}</p>
                        <p className="mt-0.5 text-xs text-muted">{empresa.razaoSocial}</p>
                      </TableCell>
                      <TableCell className="font-medium">{formatMask(empresa.cnpj, "cnpj")}</TableCell>
                      <TableCell className="text-muted">Indisponível</TableCell>
                      <TableCell className="text-muted">Indisponível</TableCell>
                      <TableCell><EmpresaStatusBadge status={empresa.status} /></TableCell>
                      <TableCell className="text-right">
                        <Link href={`/admin/empresas/${empresa.id}?retorno=${encodeURIComponent(`/admin/empresas?${empresasSearchParams(query)}`)}`} className="mr-2 inline-flex min-h-10 items-center text-sm font-semibold text-success hover:underline focus-visible:outline-2 focus-visible:outline-primary">Ver detalhes</Link>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button aria-label={`Ações da empresa ${empresa.nomeFantasia}`} disabled={operationBusy} size="icon" variant="ghost">
                              <MoreHorizontal aria-hidden="true" className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem asChild><Link href={`/admin/empresas/${empresa.id}?retorno=${encodeURIComponent(`/admin/empresas?${empresasSearchParams(query)}`)}`}>Consultar cadastro</Link></DropdownMenuItem>
                            <DropdownMenuItem
                              className={empresa.status === "ATIVA" ? "text-danger" : "text-success"}
                              onSelect={() => requestStatusChange(empresa)}
                            >
                              {empresa.status === "ATIVA" ? (
                                <><Ban aria-hidden="true" className="h-4 w-4" />Bloquear empresa</>
                              ) : (
                                <><LockOpen aria-hidden="true" className="h-4 w-4" />Desbloquear empresa</>
                              )}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )
        )}
        {page && page.total > 0 && (
          <div className="flex flex-col gap-3 border-t border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <p className="text-xs text-muted">Exibindo {page.itens.length} de {page.total} empresas · Página {page.pagina} de {totalPages}</p>
            {(totalPages > 1 || query.pagina > 1) && (
              <Pagination className="w-auto justify-start sm:justify-end">
                <PaginationContent>
                  <PaginationItem><PaginationPrevious disabled={operationBusy || query.pagina <= 1} onClick={() => navigate({ ...query, pagina: query.pagina - 1 })} /></PaginationItem>
                  {Array.from({ length: Math.min(5, totalPages) }, (_, index) => firstPageButton + index).map((number) => (
                    <PaginationItem key={number}>
                      <PaginationPage disabled={operationBusy} isActive={number === query.pagina} onClick={() => navigate({ ...query, pagina: number })} page={number} />
                    </PaginationItem>
                  ))}
                  <PaginationItem><PaginationNext disabled={operationBusy || query.pagina >= totalPages} onClick={() => navigate({ ...query, pagina: query.pagina + 1 })} /></PaginationItem>
                </PaginationContent>
              </Pagination>
            )}
          </div>
        )}
      </Card>

      <Dialog open={pendingChange !== null} onOpenChange={(open) => { if (!open) closeDialog(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pendingChange?.action === "bloquear" ? "Bloquear empresa" : "Desbloquear empresa"}</DialogTitle>
            <DialogDescription>
              {pendingChange?.action === "bloquear"
                ? `Bloquear ${pendingChange.nomeFantasia} impedirá o acesso à empresa e revogará as sessões ativas dos seus usuários.`
                : `Desbloquear ${pendingChange?.nomeFantasia} permitirá novo acesso às contas elegíveis. As sessões revogadas não serão restauradas automaticamente.`}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <p className="text-sm text-ink">Confirme a alteração do status desta empresa.</p>
            <div className="mt-4 space-y-2">
              <Label htmlFor="empresa-status-justificativa">Justificativa obrigatória</Label>
              <Textarea
                id="empresa-status-justificativa"
                value={justificativa}
                onChange={(event) => { setJustificativa(event.target.value); setJustificativaTouched(true); }}
                onBlur={() => setJustificativaTouched(true)}
                disabled={operationBusy}
                required
                aria-invalid={justificativaTouched && !normalizedJustificativa ? true : undefined}
                aria-describedby={justificativaTouched && !normalizedJustificativa
                  ? "empresa-status-justificativa-help empresa-status-justificativa-error"
                  : "empresa-status-justificativa-help"}
              />
              <p id="empresa-status-justificativa-help" className="text-xs text-muted">Informe de 10 a 500 caracteres. Espaços nas extremidades são removidos.</p>
              {justificativaTouched && !normalizedJustificativa && (
                <p id="empresa-status-justificativa-error" className="text-sm text-danger" role="alert">A justificativa deve ter de 10 a 500 caracteres.</p>
              )}
            </div>
            {operationBusy && <p className="mt-3 text-sm text-muted" role="status">Processando alteração…</p>}
            {operationError && <p className="mt-3 text-sm text-danger" role="alert">{operationError}</p>}
          </DialogBody>
          <DialogFooter>
            <Button disabled={operationBusy} onClick={closeDialog} variant="secondary">Cancelar</Button>
            {operationError && (
              <Button disabled={operationBusy} onClick={refreshAfterOperationError} variant="secondary">Atualizar dados</Button>
            )}
            <Button
              loading={operationBusy}
              disabled={operationBusy || !normalizedJustificativa}
              onClick={() => void confirmStatusChange()}
              variant={pendingChange?.action === "bloquear" ? "destructive" : "primary"}
            >
              {pendingChange?.action === "bloquear" ? "Confirmar bloqueio" : "Confirmar desbloqueio"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
