"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Pagination, PaginationContent, PaginationItem, PaginationNext,
  PaginationPage, PaginationPrevious,
} from "@/components/ui/pagination";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import {
  Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  empresasSearchParams, getTotalPages, readEmpresasQuery,
  type EmpresaStatus, type EmpresasPage, type EmpresasQuery,
} from "../model/empresa-list-item";
import { createLatestRequest } from "../model/latest-request";
import { empresasService } from "../services";
import { EmpresasRequestError } from "../services/http-empresas-service";

type ViewState =
  | { status: "loading" }
  | { status: "success"; page: EmpresasPage }
  | { status: "error"; message: string }
  | { status: "forbidden" };

const dateFormatter = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });

function EmpresaStatusBadge({ status }: { status: EmpresaStatus }) {
  return status === "ATIVA" ? (
    <Badge tone="success">Ativa</Badge>
  ) : (
    <Badge tone="danger">Bloqueada</Badge>
  );
}

export function EmpresasScreen({ initialQuery }: { initialQuery: EmpresasQuery }) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  const [search, setSearch] = useState(initialQuery.busca);
  const [cnpj, setCnpj] = useState(initialQuery.cnpj);
  const [status, setStatus] = useState(initialQuery.status);
  const [retry, setRetry] = useState(0);
  const [view, setView] = useState<ViewState>({ status: "loading" });
  const latest = useRef(createLatestRequest());

  useEffect(() => {
    const onPopState = () => {
      const restored = readEmpresasQuery(new URLSearchParams(window.location.search));
      latest.current.invalidate();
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

  function navigate(next: EmpresasQuery) {
    if (empresasSearchParams(next).toString() === empresasSearchParams(query).toString()) return;
    latest.current.invalidate();
    setView({ status: "loading" });
    setQuery(next);
    const url = new URL(window.location.href);
    url.search = empresasSearchParams(next).toString();
    window.history.pushState(null, "", url);
  }

  function submitFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate({ ...query, busca: search, cnpj, status, pagina: 1 });
  }

  const page = view.status === "success" ? view.page : null;
  const totalPages = page ? getTotalPages(page.total, page.limite) : 0;
  const firstPageButton = Math.max(1, Math.min(query.pagina - 2, totalPages - 4));

  return (
    <div className="space-y-6">
      <header>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Super Admin</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-[2rem]">Empresas</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Consulte cadastros e acompanhe o status de acesso das empresas.
        </p>
      </header>

      <Card className="overflow-hidden">
        <form className="grid gap-4 border-b border-line p-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(10rem,1fr)_auto] sm:items-end sm:p-5" onSubmit={submitFilters}>
          <div className="space-y-2">
            <Label htmlFor="company-search">Empresa</Label>
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <Input id="company-search" className="pl-10" onChange={(event) => setSearch(event.target.value)} placeholder="Razão social ou nome fantasia" type="search" value={search} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="company-cnpj">CNPJ exato</Label>
            <Input id="company-cnpj" inputMode="numeric" onChange={(event) => setCnpj(event.target.value)} placeholder="CNPJ completo" value={cnpj} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="company-status">Status</Label>
            <select id="company-status" className="flex h-10 w-full cursor-pointer rounded-control border border-line bg-surface px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" onChange={(event) => setStatus(event.target.value as EmpresaStatus | "")} value={status}>
              <option value="">Todos</option>
              <option value="ATIVA">Ativa</option>
              <option value="BLOQUEADA">Bloqueada</option>
            </select>
          </div>
          <Button type="submit">Buscar</Button>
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
              <Table className="min-w-[42rem]">
                <TableCaption className="sr-only">Lista administrativa de empresas</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Empresa</TableHead>
                    <TableHead>CNPJ</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Cadastro</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {page.itens.map((empresa) => (
                    <TableRow key={empresa.id}>
                      <TableCell>
                        <p className="font-semibold text-ink">{empresa.nomeFantasia}</p>
                        <p className="mt-0.5 text-xs text-muted">{empresa.razaoSocial}</p>
                      </TableCell>
                      <TableCell className="font-medium">{empresa.cnpj}</TableCell>
                      <TableCell><EmpresaStatusBadge status={empresa.status} /></TableCell>
                      <TableCell>{dateFormatter.format(new Date(empresa.createdAt))}</TableCell>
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
                  <PaginationItem><PaginationPrevious disabled={query.pagina <= 1} onClick={() => navigate({ ...query, pagina: query.pagina - 1 })} /></PaginationItem>
                  {Array.from({ length: Math.min(5, totalPages) }, (_, index) => firstPageButton + index).map((number) => (
                    <PaginationItem key={number}>
                      <PaginationPage isActive={number === query.pagina} onClick={() => navigate({ ...query, pagina: number })} page={number} />
                    </PaginationItem>
                  ))}
                  <PaginationItem><PaginationNext disabled={query.pagina >= totalPages} onClick={() => navigate({ ...query, pagina: query.pagina + 1 })} /></PaginationItem>
                </PaginationContent>
              </Pagination>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
