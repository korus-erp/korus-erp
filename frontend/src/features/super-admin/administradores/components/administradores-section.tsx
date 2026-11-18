"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AdministradoresPage, AdministradorEstado } from "../model/administrador";
import { administradoresService, AdministradoresRequestError } from "../services/administradores-service";

type View = { status: "loading" } | { status: "success"; page: AdministradoresPage } |
  { status: "error" } | { status: "forbidden" };

const states: Record<AdministradorEstado, { label: string; tone: "success" | "warning" | "danger" | "neutral" }> = {
  PENDENTE_ATIVACAO: { label: "Pendente de ativação", tone: "warning" },
  ATIVA: { label: "Ativa", tone: "success" },
  BLOQUEADA: { label: "Bloqueada", tone: "danger" },
  DESATIVADA: { label: "Desativada", tone: "neutral" },
};

export function AdministradoresSection({ empresa, returnHref }: { empresa: { id: string; nomeFantasia: string; razaoSocial: string }; returnHref: string }) {
  const router = useRouter();
  const [pageNumber, setPageNumber] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [view, setView] = useState<View>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    administradoresService.list(empresa.id, pageNumber, 20, controller.signal).then(
      (page) => { if (active) setView({ status: "success", page }); },
      (error: unknown) => {
        if (!active) return;
        if (error instanceof AdministradoresRequestError && error.kind === "unauthenticated") router.replace("/login");
        else setView({ status: error instanceof AdministradoresRequestError && error.kind === "forbidden" ? "forbidden" : "error" });
      },
    );
    return () => { active = false; controller.abort(); };
  }, [empresa.id, pageNumber, refresh, router]);

  function changePage(next: number) { setView({ status: "loading" }); setPageNumber(next); }
  const query = `?retorno=${encodeURIComponent(returnHref)}`;
  const newHref = `/admin/empresas/${empresa.id}/administradores/novo${query}`;
  const page = view.status === "success" ? view.page : null;
  const totalPages = page ? Math.ceil(page.total / page.limite) : 0;

  return <Card className="overflow-hidden">
    <div className="flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6"><div><h2 className="text-xl font-semibold text-ink">Administradores</h2><p className="mt-1 text-sm text-muted">Contas administrativas vinculadas à empresa.</p></div>
      {view.status === "success" && <Link href={newHref} className="inline-flex min-h-10 cursor-pointer items-center rounded-control bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground focus-visible:outline-2 focus-visible:outline-primary">Novo administrador</Link>}</div>
    {view.status === "loading" && <LoadingState message="Carregando administradores…" />}
    {view.status === "forbidden" && <p className="p-5 text-sm text-danger" role="alert">Seu perfil não permite consultar administradores.</p>}
    {view.status === "error" && <ErrorState title="Não foi possível carregar os administradores" onRetry={() => { setView({ status: "loading" }); setRefresh((value) => value + 1); }} />}
    {page && page.itens.length === 0 && <div className="p-5"><EmptyState title={page.total ? "Nenhum administrador nesta página" : "Nenhum administrador cadastrado"} description="Não há contas administrativas para exibir." />{page.total > 0 && <Button className="mt-3" variant="secondary" onClick={() => changePage(1)}>Voltar à primeira página</Button>}</div>}
    {page && page.itens.length > 0 && <div className="overflow-x-auto"><Table aria-label="Administradores" className="min-w-[42rem]"><TableHeader><TableRow><TableHead>Nome</TableHead><TableHead mobileFullWidth>E-mail</TableHead><TableHead>Estado da conta</TableHead><TableHead className="text-right" mobileRole="actions">Ações</TableHead></TableRow></TableHeader><TableBody>
      {page.itens.map((item) => <TableRow key={item.id}><TableCell className="font-semibold">{item.nome}</TableCell><TableCell>{item.email}</TableCell><TableCell><Badge tone={states[item.estado].tone}>{states[item.estado].label}</Badge></TableCell><TableCell className="text-right"><Link href={`/admin/empresas/${empresa.id}/administradores/${item.id}${query}`} aria-label={`Ver administrador ${item.nome}`} className="inline-flex min-h-8 cursor-pointer items-center rounded-control px-3 py-1.5 text-xs font-semibold text-success hover:underline focus-visible:outline-2 focus-visible:outline-primary">Ver usuário</Link></TableCell></TableRow>)}
    </TableBody></Table></div>}
    {page && page.total > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-4 text-sm text-muted"><span>Exibindo {page.itens.length} de {page.total} administradores</span><div className="flex items-center gap-3"><Button size="sm" variant="ghost" disabled={pageNumber <= 1} onClick={() => changePage(pageNumber - 1)}>Anterior</Button><span>Página {pageNumber} de {totalPages}</span><Button size="sm" variant="ghost" disabled={pageNumber >= totalPages} onClick={() => changePage(pageNumber + 1)}>Próxima</Button></div></div>}
  </Card>;
}
