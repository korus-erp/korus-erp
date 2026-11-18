"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { HistoricoBloqueios } from "../model/historico-bloqueios";
import { listarHistoricoBloqueios } from "../services/operacionais-http";
import { mensagemOperacional } from "../services/operacionais-feedback";

type View =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "success"; data: HistoricoBloqueios };
export function OperacionalHistory({
  empresaId,
  filialId,
  usuarioId,
}: {
  empresaId: string;
  filialId: string;
  usuarioId: string;
}) {
  const router = useRouter();
  const [pagina, setPagina] = useState(1);
  const [retry, setRetry] = useState(0);
  const [view, setView] = useState<View>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    listarHistoricoBloqueios(
      empresaId,
      filialId,
      usuarioId,
      pagina,
      controller.signal,
    ).then(
      (data) => {
        if (!controller.signal.aborted) setView({ status: "success", data });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setView({
            status: "error",
            message: mensagemOperacional(error, "history", router),
          });
      },
    );
    return () => controller.abort();
  }, [empresaId, filialId, usuarioId, pagina, retry, router]);
  function navigate(next: number) {
    setView({ status: "loading" });
    setPagina(next);
  }
  const page = view.status === "success" ? view.data : null;
  const formatter = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "medium",
  });
  return (
    <Card
      className="overflow-hidden"
      aria-busy={view.status === "loading" || undefined}
    >
      <header className="border-b border-line p-4 sm:p-5">
        <h2 className="text-lg font-semibold">Histórico de bloqueios</h2>
        <p className="mt-1 text-sm text-muted">
          Bloqueios e desbloqueios registrados nesta filial, do mais recente
          para o mais antigo.
        </p>
      </header>
      {view.status === "loading" && (
        <LoadingState message="Carregando histórico de bloqueios…" />
      )}
      {view.status === "error" && (
        <ErrorState
          title="Não foi possível carregar o histórico"
          description={view.message}
          onRetry={() => {
            setView({ status: "loading" });
            setRetry((value) => value + 1);
          }}
        />
      )}
      {page &&
        (page.itens.length ? (
          <Table className="min-w-[48rem]">
            <TableCaption className="sr-only">
              Bloqueios e desbloqueios do usuário na filial consultada
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Ação</TableHead>
                <TableHead mobileFullWidth>Motivo</TableHead>
                <TableHead>Responsável</TableHead>
                <TableHead>Data e hora</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.itens.map((event) => (
                <TableRow key={event.id}>
                  <TableCell>
                    <Badge
                      tone={
                        event.acao === "BLOQUEAR_CONTA" ? "danger" : "success"
                      }
                    >
                      {event.acao === "BLOQUEAR_CONTA"
                        ? "Bloqueio"
                        : "Desbloqueio"}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-md whitespace-pre-wrap break-words">
                    {event.motivo ?? "Motivo não registrado"}
                  </TableCell>
                  <TableCell className="font-semibold">
                    {event.responsavel}
                  </TableCell>
                  <TableCell>
                    <time dateTime={event.ocorridoEm}>
                      {formatter.format(new Date(event.ocorridoEm))}
                    </time>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <div className="p-5 sm:p-8">
            <EmptyState
              title="Nenhum bloqueio ou desbloqueio registrado"
              description="Não há eventos desse usuário na filial consultada."
            />
          </div>
        ))}
      {page && page.total > 0 && (
        <footer className="flex flex-col gap-3 border-t border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className="text-xs text-muted">
            Exibindo {page.itens.length} de {page.total} registros · Página{" "}
            {pagina} de {Math.max(1, Math.ceil(page.total / page.limite))}
          </p>
          {page.total > page.limite && (
            <Pagination className="w-auto justify-start sm:justify-end">
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious
                    disabled={pagina <= 1}
                    onClick={() => navigate(pagina - 1)}
                  />
                </PaginationItem>
                <PaginationItem>
                  <span aria-current="page" className="px-3 text-sm">
                    {pagina}
                  </span>
                </PaginationItem>
                <PaginationItem>
                  <PaginationNext
                    disabled={pagina >= Math.ceil(page.total / page.limite)}
                    onClick={() => navigate(pagina + 1)}
                  />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          )}
        </footer>
      )}
    </Card>
  );
}
