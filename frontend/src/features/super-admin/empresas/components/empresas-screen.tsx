"use client";

import {
  Ban,
  LockOpen,
  MoreHorizontal,
  Plus,
  Search,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPage,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  filterEmpresas,
  formatTotalFiliais,
  getTotalPages,
  paginateEmpresas,
  type EmpresaListItem,
  type EmpresaStatus,
} from "../model/empresa-list-item";
import type { EmpresasListState } from "../services/empresas-service";

const PAGE_SIZE = 5;

type PendingStatusChange = {
  empresaId: string;
  nextStatus: EmpresaStatus;
};

function EmpresaStatusBadge({ status }: { status: EmpresaStatus }) {
  return status === "ativa" ? (
    <Badge tone="success">Ativa</Badge>
  ) : (
    <Badge tone="danger">Bloqueada</Badge>
  );
}

export function EmpresasScreen({
  initialState,
}: {
  initialState: EmpresasListState;
}) {
  const initialEmpresas =
    initialState.status === "success" ? initialState.data : [];
  const [empresas, setEmpresas] = useState<readonly EmpresaListItem[]>(
    initialEmpresas,
  );
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [pendingStatusChange, setPendingStatusChange] =
    useState<PendingStatusChange | null>(null);
  const [statusChangeReason, setStatusChangeReason] = useState("");

  const filteredEmpresas = useMemo(
    () => filterEmpresas(empresas, search),
    [empresas, search],
  );
  const totalPages = getTotalPages(filteredEmpresas.length, PAGE_SIZE);
  const visibleEmpresas = paginateEmpresas(
    filteredEmpresas,
    currentPage,
    PAGE_SIZE,
  );
  const selectedEmpresa = pendingStatusChange
    ? empresas.find(({ id }) => id === pendingStatusChange.empresaId)
    : undefined;
  const isBlocking = pendingStatusChange?.nextStatus === "bloqueada";

  function handleSearchChange(value: string) {
    setSearch(value);
    setCurrentPage(1);
  }

  function confirmStatusChange() {
    if (!pendingStatusChange || !statusChangeReason.trim()) {
      return;
    }

    setEmpresas((currentEmpresas) =>
      currentEmpresas.map((empresa) =>
        empresa.id === pendingStatusChange.empresaId
          ? { ...empresa, status: pendingStatusChange.nextStatus }
          : empresa,
      ),
    );
    setPendingStatusChange(null);
    setStatusChangeReason("");
  }

  function requestStatusChange(change: PendingStatusChange) {
    setStatusChangeReason("");
    setPendingStatusChange(change);
  }

  function closeStatusChangeDialog() {
    setPendingStatusChange(null);
    setStatusChangeReason("");
  }

  if (initialState.status === "loading") {
    return <LoadingState message="Carregando empresas…" />;
  }

  if (initialState.status === "error") {
    return (
      <ErrorState
        description={initialState.message}
        onRetry={() => window.location.reload()}
        title="Não foi possível carregar as empresas"
      />
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
            Super Admin
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-[2rem]">
            Empresas
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Consulte cadastros, acompanhe o status de acesso e visualize a
            quantidade agregada de filiais.
          </p>
        </div>
        <div>
          <Button
            aria-describedby="new-company-unavailable"
            className="w-full sm:w-auto"
            disabled
            title="Cadastro de empresa ainda não integrado"
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            Nova empresa
          </Button>
          <span id="new-company-unavailable" className="sr-only">
            O fluxo de cadastro ainda não possui rota ou contrato integrado.
          </span>
        </div>
      </header>

      <Card className="overflow-hidden">
        <div className="border-b border-line p-4 sm:p-5">
          <div className="relative max-w-md">
            <Label className="sr-only" htmlFor="company-search">
              Buscar empresa
            </Label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            />
            <Input
              id="company-search"
              className="pl-10"
              onChange={(event) => handleSearchChange(event.target.value)}
              placeholder="Buscar empresa..."
              type="search"
              value={search}
            />
          </div>
        </div>

        {empresas.length === 0 ? (
          <div className="p-5 sm:p-8">
            <EmptyState
              title="Nenhuma empresa cadastrada"
              description="Os cadastros de empresas aparecerão aqui quando estiverem disponíveis."
            />
          </div>
        ) : filteredEmpresas.length === 0 ? (
          <div className="p-5 sm:p-8">
            <EmptyState
              title="Nenhuma empresa encontrada"
              description="Revise o texto informado e tente uma busca diferente."
            />
          </div>
        ) : (
          <>
            <Table className="min-w-[52rem]">
              <TableCaption className="sr-only">
                Lista administrativa de empresas
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Empresa</TableHead>
                  <TableHead>Identificação</TableHead>
                  <TableHead>Filiais</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleEmpresas.map((empresa) => (
                  <TableRow key={empresa.id}>
                    <TableCell>
                      <p className="font-semibold text-ink">
                        {empresa.nomeFantasia}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">
                        {empresa.razaoSocial}
                      </p>
                    </TableCell>
                    <TableCell className="font-medium">
                      {empresa.cnpj}
                    </TableCell>
                    <TableCell>
                      {formatTotalFiliais(empresa.totalFiliais)}
                    </TableCell>
                    <TableCell>
                      <EmpresaStatusBadge status={empresa.status} />
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            aria-label={`Ações da empresa ${empresa.nomeFantasia}`}
                            size="icon"
                            variant="ghost"
                          >
                            <MoreHorizontal
                              aria-hidden="true"
                              className="h-4 w-4"
                            />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {empresa.status === "ativa" ? (
                            <DropdownMenuItem
                              className="text-danger"
                              onSelect={() =>
                                requestStatusChange({
                                  empresaId: empresa.id,
                                  nextStatus: "bloqueada",
                                })
                              }
                            >
                              <Ban aria-hidden="true" className="h-4 w-4" />
                              Bloquear empresa
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem
                              className="text-success"
                              onSelect={() =>
                                requestStatusChange({
                                  empresaId: empresa.id,
                                  nextStatus: "ativa",
                                })
                              }
                            >
                              <LockOpen
                                aria-hidden="true"
                                className="h-4 w-4"
                              />
                              Desbloquear empresa
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <div className="flex flex-col gap-3 border-t border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <p className="text-xs text-muted">
                Exibindo {visibleEmpresas.length} de {filteredEmpresas.length}{" "}
                empresas
              </p>
              {totalPages > 1 && (
                <Pagination className="w-auto justify-start sm:justify-end">
                  <PaginationContent>
                    <PaginationItem>
                      <PaginationPrevious
                        disabled={currentPage === 1}
                        onClick={() =>
                          setCurrentPage((page) => Math.max(1, page - 1))
                        }
                      />
                    </PaginationItem>
                    {Array.from({ length: totalPages }, (_, index) => {
                      const page = index + 1;

                      return (
                        <PaginationItem key={page}>
                          <PaginationPage
                            isActive={page === currentPage}
                            onClick={() => setCurrentPage(page)}
                            page={page}
                          />
                        </PaginationItem>
                      );
                    })}
                    <PaginationItem>
                      <PaginationNext
                        disabled={currentPage === totalPages}
                        onClick={() =>
                          setCurrentPage((page) =>
                            Math.min(totalPages, page + 1),
                          )
                        }
                      />
                    </PaginationItem>
                  </PaginationContent>
                </Pagination>
              )}
            </div>
          </>
        )}
      </Card>

      <Dialog
        open={pendingStatusChange !== null}
        onOpenChange={(open) => {
          if (!open) {
            closeStatusChangeDialog();
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {isBlocking ? "Bloquear empresa" : "Desbloquear empresa"}
            </DialogTitle>
            <DialogDescription>
              Confirme a alteração de acesso para {selectedEmpresa?.nomeFantasia}.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <p className="text-sm leading-6 text-ink">
              {isBlocking
                ? "Ao bloquear esta empresa, o acesso de todos os seus usuários será interrompido e as sessões atuais serão revogadas."
                : "Ao desbloquear esta empresa, contas individualmente desabilitadas continuarão desabilitadas e sessões anteriores não serão restauradas."}
            </p>
            <p className="mt-3 text-xs leading-5 text-muted">
              Nesta etapa, a alteração é aplicada somente à fixture local da
              tela e não representa persistência no backend.
            </p>
            <div className="mt-5 space-y-2">
              <Label htmlFor="status-change-reason">Justificativa</Label>
              <Textarea
                id="status-change-reason"
                onChange={(event) => setStatusChangeReason(event.target.value)}
                placeholder="Informe o motivo da alteração"
                required
                value={statusChangeReason}
              />
              <p className="text-xs leading-5 text-muted">
                Operações de bloqueio e desbloqueio devem ser justificadas e
                auditadas pelo backend quando houver integração.
              </p>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              onClick={closeStatusChangeDialog}
              variant="secondary"
            >
              Cancelar
            </Button>
            <Button
              disabled={!statusChangeReason.trim()}
              onClick={confirmStatusChange}
              variant={isBlocking ? "destructive" : "primary"}
            >
              {isBlocking ? "Bloquear empresa" : "Desbloquear empresa"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
