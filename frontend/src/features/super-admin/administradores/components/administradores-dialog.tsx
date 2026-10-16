"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Pagination, PaginationContent, PaginationItem, PaginationNext, PaginationPage, PaginationPrevious,
} from "@/components/ui/pagination";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { normalizeAdminEmail, normalizeAdminName } from "../../empresas/model/empresa-cadastro";
import { createLatestRequest } from "../../empresas/model/latest-request";
import type { Administrador, AdministradorEstado, AdministradoresPage } from "../model/administrador";
import { administradoresService, AdministradoresRequestError } from "../services/administradores-service";

type ListView = { status: "loading" } | { status: "success"; page: AdministradoresPage } |
  { status: "error"; message: string } | { status: "forbidden" };
type DetailView = { status: "loading" } | { status: "success"; item: Administrador } |
  { status: "error"; message: string } | { status: "not-found" };
type Mode = "list" | "create" | "detail";

const dateFormatter = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });

function EstadoBadge({ estado }: { estado: AdministradorEstado }) {
  const presentation = {
    PENDENTE_ATIVACAO: { label: "Pendente de ativação", tone: "warning" },
    ATIVA: { label: "Ativa", tone: "success" },
    BLOQUEADA: { label: "Bloqueada", tone: "danger" },
    DESATIVADA: { label: "Desativada", tone: "neutral" },
  } as const;
  return <Badge tone={presentation[estado].tone}>{presentation[estado].label}</Badge>;
}

function requestMessage(error: unknown): string {
  if (!(error instanceof AdministradoresRequestError)) return "Serviço indisponível. Tente novamente.";
  switch (error.kind) {
    case "invalid": return "Confira os dados informados e tente novamente.";
    case "forbidden": return "Seu perfil não permite esta operação.";
    case "not-found": return "Empresa ou administrador não encontrado. Atualize os dados.";
    case "conflict": return "Este e-mail já está cadastrado. Corrija o endereço e tente novamente.";
    default: return "Serviço indisponível. Tente novamente em instantes.";
  }
}

export function AdministradoresDialog({ empresa, onClose, onBackToCompany, initialMode = "list", initialDetailId = null }: {
  empresa: { id: string; nomeFantasia: string; razaoSocial: string };
  onClose: () => void;
  onBackToCompany: () => void;
  initialMode?: Mode;
  initialDetailId?: string | null;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [pagina, setPagina] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [list, setList] = useState<ListView>({ status: "loading" });
  const [detailId, setDetailId] = useState<string | null>(initialDetailId);
  const [detail, setDetail] = useState<DetailView>({ status: "loading" });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const returnFocus = useRef<HTMLElement | null>(
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  const submitLock = useRef(false);
  const listGate = useRef(createLatestRequest());
  const detailGate = useRef(createLatestRequest());

  useEffect(() => {
    if (mode !== "list") return;
    const controller = new AbortController();
    const gate = listGate.current;
    const isCurrent = gate.begin();
    administradoresService.list(empresa.id, pagina, 20, controller.signal).then(
      (page) => { if (isCurrent()) setList({ status: "success", page }); },
      (cause: unknown) => {
        if (!isCurrent()) return;
        if (cause instanceof AdministradoresRequestError && cause.kind === "unauthenticated") {
          router.replace("/login");
        } else if (cause instanceof AdministradoresRequestError && cause.kind === "forbidden") {
          setList({ status: "forbidden" });
        } else {
          setList({ status: "error", message: requestMessage(cause) });
        }
      },
    );
    return () => { gate.invalidate(); controller.abort(); };
  }, [empresa.id, mode, pagina, refresh, router]);

  useEffect(() => {
    if (mode !== "detail" || !detailId) return;
    const controller = new AbortController();
    const gate = detailGate.current;
    const isCurrent = gate.begin();
    administradoresService.get(empresa.id, detailId, controller.signal).then(
      (item) => { if (isCurrent()) setDetail({ status: "success", item }); },
      (cause: unknown) => {
        if (!isCurrent()) return;
        if (cause instanceof AdministradoresRequestError && cause.kind === "unauthenticated") {
          router.replace("/login");
        } else if (cause instanceof AdministradoresRequestError && cause.kind === "not-found") {
          setDetail({ status: "not-found" });
        } else {
          setDetail({ status: "error", message: requestMessage(cause) });
        }
      },
    );
    return () => { gate.invalidate(); controller.abort(); };
  }, [detailId, empresa.id, mode, router]);

  function close() {
    if (!submitLock.current) onClose();
  }

  function openDetail(id: string) {
    setDetailId(id);
    setDetail({ status: "loading" });
    setMode("detail");
  }

  function openCreate() {
    setName(""); setEmail(""); setTouched(false); setError(null);
    setMode("create");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;
    setTouched(true);
    const nome = normalizeAdminName(name);
    const normalizedEmail = normalizeAdminEmail(email);
    if (!nome || !normalizedEmail) {
      document.getElementById(!nome ? "novo-admin-nome" : "novo-admin-email")?.focus();
      return;
    }
    submitLock.current = true;
    setBusy(true); setError(null);
    try {
      await administradoresService.create(empresa.id, { nome, email: normalizedEmail });
      setFeedback("Administrador cadastrado. Conta pendente de ativação.");
      setList({ status: "loading" });
      setMode("list");
      setPagina(1);
      setRefresh((value) => value + 1);
    } catch (cause) {
      if (cause instanceof AdministradoresRequestError && cause.kind === "unauthenticated") router.replace("/login");
      else setError(requestMessage(cause));
    } finally { submitLock.current = false; setBusy(false); }
  }

  const page = list.status === "success" ? list.page : null;
  const totalPages = page ? Math.ceil(page.total / page.limite) : 0;
  const firstPageButton = Math.max(1, Math.min(pagina - 2, totalPages - 4));

  return <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
    <DialogContent className="max-w-4xl" onCloseAutoFocus={(event) => {
      if (returnFocus.current?.isConnected) {
        event.preventDefault();
        returnFocus.current.focus();
      }
    }}>
      <DialogHeader>
        <DialogTitle>{mode === "create" ? "Novo administrador" : mode === "detail" ? "Detalhes do administrador" : "Administradores da empresa"}</DialogTitle>
        <DialogDescription>{empresa.nomeFantasia} · {empresa.razaoSocial}</DialogDescription>
      </DialogHeader>

      {mode === "list" && <>
        <DialogBody className="space-y-4">
          {feedback && <p className="rounded-control border border-success bg-success-soft px-4 py-3 text-sm text-ink" role="status">{feedback}</p>}
          {list.status === "loading" && <LoadingState message="Carregando administradores…" />}
          {list.status === "forbidden" && <p role="alert" className="text-sm text-danger">Seu perfil não permite consultar administradores.</p>}
          {list.status === "error" && <ErrorState title="Não foi possível carregar os administradores" description={list.message}
            onRetry={() => { setList({ status: "loading" }); setRefresh((value) => value + 1); }} />}
          {page && page.itens.length === 0 && <>
            <EmptyState title={page.total === 0 ? "Nenhum administrador cadastrado" : "Nenhum administrador nesta página"}
              description={page.total === 0 ? "Cadastre um administrador para esta empresa." : "Volte à primeira página para continuar."} />
            {page.total > 0 && <Button variant="secondary" onClick={() => { setList({ status: "loading" }); setPagina(1); }}>Voltar à primeira página</Button>}
          </>}
          {page && page.itens.length > 0 && <div className="overflow-x-auto">
            <Table className="min-w-[38rem]">
              <TableCaption className="sr-only">Administradores de {empresa.nomeFantasia}</TableCaption>
              <TableHeader><TableRow><TableHead>Nome</TableHead><TableHead>E-mail</TableHead><TableHead>Estado</TableHead><TableHead className="text-right">Detalhes</TableHead></TableRow></TableHeader>
              <TableBody>{page.itens.map((item) => <TableRow key={item.id}>
                <TableCell className="font-medium">{item.nome}</TableCell>
                <TableCell>{item.email}</TableCell>
                <TableCell><EstadoBadge estado={item.estado} /></TableCell>
                <TableCell className="text-right"><Button variant="secondary" size="sm" onClick={() => openDetail(item.id)}
                  aria-label={`Consultar administrador ${item.nome}`}>Consultar</Button></TableCell>
              </TableRow>)}</TableBody>
            </Table>
          </div>}
          {page && page.total > 0 && <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted">Exibindo {page.itens.length} de {page.total} administradores · Página {page.pagina} de {totalPages}</p>
            {(totalPages > 1 || pagina > 1) && <Pagination className="w-auto justify-start sm:justify-end"><PaginationContent>
              <PaginationItem><PaginationPrevious disabled={pagina <= 1} onClick={() => { setList({ status: "loading" }); setPagina(pagina - 1); }} /></PaginationItem>
              {Array.from({ length: Math.min(5, totalPages) }, (_, index) => firstPageButton + index).map((number) => <PaginationItem key={number}>
                <PaginationPage page={number} isActive={number === pagina} onClick={() => { setList({ status: "loading" }); setPagina(number); }} />
              </PaginationItem>)}
              <PaginationItem><PaginationNext disabled={pagina >= totalPages} onClick={() => { setList({ status: "loading" }); setPagina(pagina + 1); }} /></PaginationItem>
            </PaginationContent></Pagination>}
          </div>}
        </DialogBody>
        <DialogFooter><Button variant="secondary" onClick={onBackToCompany}>Voltar à empresa</Button>
          {list.status !== "forbidden" && <Button onClick={openCreate}>Novo administrador</Button>}</DialogFooter>
      </>}

      {mode === "create" && <form noValidate aria-busy={busy || undefined} onSubmit={(event) => void submit(event)}>
        <DialogBody className="space-y-5">
          <p className="text-sm text-muted">Cadastre uma conta administrativa para esta empresa. A conta ficará pendente de ativação.</p>
          <div className="space-y-2">
            <Label htmlFor="novo-admin-nome">Nome</Label>
            <Input id="novo-admin-nome" value={name} onChange={(event) => setName(event.target.value)} disabled={busy} required autoComplete="name"
              aria-invalid={touched && !normalizeAdminName(name) ? true : undefined}
              aria-describedby={touched && !normalizeAdminName(name) ? "novo-admin-nome-error" : undefined} />
            {touched && !normalizeAdminName(name) && <p id="novo-admin-nome-error" className="text-sm text-danger" role="alert">Informe um nome de até 200 caracteres.</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="novo-admin-email">E-mail</Label>
            <Input id="novo-admin-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} disabled={busy}
              required maxLength={254} autoComplete="email"
              aria-invalid={touched && !normalizeAdminEmail(email) ? true : undefined}
              aria-describedby={touched && !normalizeAdminEmail(email) ? "novo-admin-email-error" : undefined} />
            {touched && !normalizeAdminEmail(email) && <p id="novo-admin-email-error" className="text-sm text-danger" role="alert">Informe um e-mail válido de até 254 caracteres.</p>}
          </div>
          {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        </DialogBody>
        <DialogFooter><Button variant="secondary" disabled={busy} onClick={() => setMode("list")}>Cancelar</Button>
          <Button type="submit" loading={busy} disabled={busy}>Cadastrar administrador</Button></DialogFooter>
      </form>}

      {mode === "detail" && <>
        <DialogBody>
          {detail.status === "loading" && <LoadingState message="Carregando administrador…" />}
          {detail.status === "not-found" && <p role="alert" className="text-sm text-danger">Administrador não encontrado nesta empresa.</p>}
          {detail.status === "error" && <p role="alert" className="text-sm text-danger">{detail.message}</p>}
          {detail.status === "success" && <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div><dt className="text-muted">Nome</dt><dd className="font-medium">{detail.item.nome}</dd></div>
            <div><dt className="text-muted">E-mail</dt><dd className="font-medium">{detail.item.email}</dd></div>
            <div><dt className="text-muted">Estado</dt><dd><EstadoBadge estado={detail.item.estado} /></dd></div>
            <div><dt className="text-muted">Habilitada</dt><dd>{detail.item.habilitada ? "Sim" : "Não"}</dd></div>
            <div><dt className="text-muted">Identificador</dt><dd className="break-all font-mono text-xs">{detail.item.id}</dd></div>
            <div><dt className="text-muted">Empresa vinculada</dt><dd className="break-all font-mono text-xs">{detail.item.empresaId}</dd></div>
            <div><dt className="text-muted">Cadastro</dt><dd>{dateFormatter.format(new Date(detail.item.createdAt))}</dd></div>
            <div><dt className="text-muted">Última atualização</dt><dd>{dateFormatter.format(new Date(detail.item.updatedAt))}</dd></div>
          </dl>}
        </DialogBody>
        <DialogFooter><Button variant="secondary" onClick={() => { setList({ status: "loading" }); setMode("list"); }}>Voltar aos administradores</Button></DialogFooter>
      </>}
    </DialogContent>
  </Dialog>;
}
