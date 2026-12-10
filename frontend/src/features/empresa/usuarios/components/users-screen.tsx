"use client";

import Image from "next/image";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SectionTabs } from "@/components/ui/section-tabs";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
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
import { useToast } from "@/components/ui/toast";
import type { PerfilEmpresa } from "../../shell/model/empresa-context";
import type { FilialAtiva } from "../../shell/model/filial-context";
import {
  FilialContextRequestError,
  listarFiliaisAtivas,
} from "../../shell/services/filial-context-service";
import {
  isSituacao,
  operacionaisSearchParams,
  readOperacionaisQuery,
  readSelecaoOperacional,
  situacoesOperacional,
  type SelecaoOperacional,
  type Operacional,
  type OperacionaisPage,
  type OperacionaisQuery,
  type AcaoAcessoOperacional,
} from "../model/operacional";
import {
  consultarOperacional,
  listarOperacionais,
  OperacionalRequestError,
  solicitarConviteOperacional,
} from "../services/operacionais-http";
import { mensagemOperacional } from "../services/operacionais-feedback";
import { OperacionalEditor } from "./operacional-editor";
import { OperacionalTransfer } from "./operacional-transfer";
import { OperacionalAccess } from "./operacional-access";
import { OperacionalHistory } from "./operacional-history";

type View<T> =
  | { status: "loading" }
  | { status: "success"; data: T }
  | { status: "error"; message: string };
const navigationLinkClass =
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 py-2 text-sm font-semibold text-ink hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-strong focus-visible:ring-offset-2";
const tableLinkClass =
  "inline-flex min-h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-control bg-transparent px-4 py-2 text-sm font-semibold text-ink transition-[background-color,border-color,color,opacity] duration-150 hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-strong focus-visible:ring-offset-2 focus-visible:ring-offset-surface";
function Situacao({ usuario }: { usuario: Operacional }) {
  return (
    <Badge
      className="rounded-lg font-medium"
      tone={
        usuario.estado === "ATIVA"
          ? "success"
          : usuario.estado === "BLOQUEADA"
            ? "danger"
            : usuario.estado === "PENDENTE_ATIVACAO"
              ? "warning"
              : "neutral"
      }
    >
      {situacoesOperacional[usuario.estado]}
      {usuario.estado === "ATIVA" && !usuario.habilitada
        ? " · acesso desabilitado"
        : ""}
    </Badge>
  );
}

export function UsersScreen({
  empresaId,
  filialIdAtiva,
  todasFiliais = false,
  initialQuery,
  initialSelection = null,
  perfil,
}: {
  empresaId: string;
  filialIdAtiva: string | null;
  todasFiliais?: boolean;
  initialQuery: OperacionaisQuery;
  initialSelection?: SelecaoOperacional | null;
  perfil: PerfilEmpresa;
}) {
  const router = useRouter();
  const notify = useToast();
  const [query, setQuery] = useState(initialQuery);
  const [search, setSearch] = useState(initialQuery.busca);
  const [selection, setSelection] = useState(initialSelection);
  const [detailTab, setDetailTab] = useState("dados");
  const [list, setList] = useState<View<OperacionaisPage>>({
    status: "loading",
  });
  const [detail, setDetail] = useState<View<Operacional>>({
    status: "loading",
  });
  const [filiais, setFiliais] = useState<readonly FilialAtiva[]>([]);
  const [reload, setReload] = useState(0);
  const [editor, setEditor] = useState<{ usuario: Operacional | null } | null>(
    null,
  );
  const [transfer, setTransfer] = useState<Operacional | null>(null);
  const [accessChange, setAccessChange] = useState<{
    usuario: Operacional;
    acao: AcaoAcessoOperacional;
  } | null>(null);
  const [created, setCreated] = useState<Operacional | null>(null);
  const [cadastroConcluido, setCadastroConcluido] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const inviteGuard = useRef(false);
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const returnId = useRef<string | null>(null);
  const allowed = perfil === "ADMINISTRADOR";
  const selectedFilial = filiais.find((f) => f.id === filialIdAtiva);
  const canWrite = allowed && !!selectedFilial && list.status === "success";
  const nomeFilial = selectedFilial?.nome ?? "Filial indisponível";
  const usuario =
    selection &&
    detail.status === "success" &&
    detail.data.id === selection.id &&
    detail.data.filialId === selection.filialId
      ? detail.data
      : null;

  useEffect(() => {
    const restore = () => {
      const p = new URLSearchParams(window.location.search);
      const q = readOperacionaisQuery(p);
      setQuery(q);
      setSearch(q.busca);
      setSelection(readSelecaoOperacional(p));
      setDetail({ status: "loading" });
      setList({ status: "loading" });
      setEditor(null);
      setTransfer(null);
      setAccessChange(null);
      setCreated(null);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    Promise.all([
      listarFiliaisAtivas(empresaId, controller.signal),
      listarOperacionais(empresaId, filialIdAtiva, query, controller.signal),
    ]).then(
      ([branches, data]) => {
        if (controller.signal.aborted) return;
        if (
          (filialIdAtiva && !branches.some((f) => f.id === filialIdAtiva)) ||
          data.itens.some((u) => !branches.some((f) => f.id === u.filialId))
        ) {
          setList({
            status: "error",
            message:
              "A filial não está disponível para este acesso. Selecione uma filial ativa no cabeçalho.",
          });
          return;
        }
        setFiliais(branches);
        const ultimaPagina = Math.max(1, Math.ceil(data.total / data.limite));
        if (query.pagina > ultimaPagina) {
          setQuery({ ...query, pagina: ultimaPagina });
          setList({ status: "loading" });
          const url = new URL(window.location.href);
          url.searchParams.set("pagina", String(ultimaPagina));
          window.history.replaceState(null, "", url);
          return;
        }
        setList({ status: "success", data });
      },
      (e: unknown) => {
        if (controller.signal.aborted) return;
        const error =
          e instanceof FilialContextRequestError
            ? new OperacionalRequestError(e.kind)
            : e;
        setList({
          status: "error",
          message: mensagemOperacional(error, "list", router),
        });
      },
    );
    return () => controller.abort();
  }, [allowed, empresaId, filialIdAtiva, query, reload, router]);
  useEffect(() => {
    if (!allowed || !selection) return;
    const controller = new AbortController();
    consultarOperacional(
      empresaId,
      selection.filialId,
      selection.id,
      controller.signal,
    ).then(
      (data) => {
        if (!controller.signal.aborted) setDetail({ status: "success", data });
      },
      (e: unknown) => {
        if (!controller.signal.aborted)
          setDetail({
            status: "error",
            message: mensagemOperacional(e, "list", router),
          });
      },
    );
    return () => controller.abort();
  }, [allowed, empresaId, selection, reload, router]);
  useEffect(() => {
    if (selection && detail.status === "success") detailTitle.current?.focus();
    if (!selection && list.status === "success" && returnId.current) {
      document.getElementById(`consultar-${returnId.current}`)?.focus();
      returnId.current = null;
    }
  }, [selection, detail.status, list.status]);

  function href(next: OperacionaisQuery, selected: SelecaoOperacional | null) {
    const p = operacionaisSearchParams(next);
    if (filialIdAtiva) p.set("filialId", filialIdAtiva);
    else if (todasFiliais) p.set("contextoFiliais", "todas");
    if (selected) {
      p.set("usuarioId", selected.id);
      p.set("usuarioFilialId", selected.filialId);
    }
    return `/app/usuarios?${p}`;
  }
  function writeUrl(
    next: OperacionaisQuery,
    selected: SelecaoOperacional | null,
  ) {
    window.history.pushState(null, "", href(next, selected));
  }
  function followLink(
    event: MouseEvent<HTMLAnchorElement>,
    follow: () => void,
  ) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    follow();
  }
  function navigate(next: OperacionaisQuery) {
    setQuery(next);
    setList({ status: "loading" });
    writeUrl(next, null);
  }
  function consult(item: Operacional) {
    setDetailTab("dados");
    const selected = { id: item.id, filialId: item.filialId };
    setDetail({ status: "loading" });
    setSelection(selected);
    returnId.current = item.id;
    writeUrl(query, selected);
  }
  function back() {
    setSelection(null);
    writeUrl(query, null);
  }
  function refresh() {
    setList({ status: "loading" });
    setDetail({ status: "loading" });
    setReload((n) => n + 1);
  }
  function searchSubmit(e: FormEvent) {
    e.preventDefault();
    navigate({ ...query, busca: search.trim(), pagina: 1 });
  }
  async function invite(item: Operacional) {
    if (!canWrite || !filialIdAtiva || inviteGuard.current) return;
    inviteGuard.current = true;
    setInviting(true);
    setInviteError(null);
    try {
      await solicitarConviteOperacional(empresaId, filialIdAtiva, item.id);
      notify({
        type: "info",
        title: "Convite solicitado",
        message:
          "A solicitação foi registrada. O envio ainda não foi confirmado pelo serviço de e-mail.",
      });
      setCreated(null);
    } catch (e) {
      setInviteError(mensagemOperacional(e, "invite", router));
    } finally {
      inviteGuard.current = false;
      setInviting(false);
    }
  }
  if (!allowed)
    return (
      <section role="alert">
        <h1 className="text-xl font-semibold">Acesso negado</h1>
        <p>Você não tem permissão para acessar esta área.</p>
      </section>
    );
  const page = list.status === "success" ? list.data : null;
  const pages = page ? Math.max(1, Math.ceil(page.total / page.limite)) : 1;
  const canManageUser = canWrite && usuario?.filialId === filialIdAtiva;
  return (
    <section className="space-y-5" aria-labelledby="usuarios-title">
      {selection ? (
        <>
          <Link
            href={href(query, null)}
            className={navigationLinkClass}
            onClick={(event) => followLink(event, back)}
          >
            ← Voltar para usuários
          </Link>
          {(detail.status === "loading" ||
            (detail.status === "success" && !usuario)) && (
            <LoadingState message="Carregando usuário…" />
          )}
          {detail.status === "error" && (
            <ErrorState
              title="Não foi possível consultar o usuário"
              description={detail.message}
              onRetry={refresh}
            />
          )}
          {usuario && (
            <>
              <h1
                ref={detailTitle}
                tabIndex={-1}
                id="usuarios-title"
                className="break-words text-[28px] font-semibold leading-[42px] outline-none"
              >
                {usuario.nome}
              </h1>
              <p className="text-sm text-muted">
                Dados do usuário operacional{" "}
                {filialIdAtiva
                  ? "na filial selecionada."
                  : "em consulta consolidada."}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Situacao usuario={usuario} />
                {canManageUser && (
                  <>
                    <Button
                      variant="secondary"
                      className="min-h-11"
                      onClick={() => setEditor({ usuario })}
                    >
                      Editar dados
                    </Button>
                    <Button onClick={() => setTransfer(usuario)}>
                      Transferir de filial
                    </Button>
                    {(usuario.estado === "ATIVA" ||
                      usuario.estado === "BLOQUEADA") && (
                      <Button
                        variant="secondary"
                        onClick={() =>
                          setAccessChange({
                            usuario,
                            acao:
                              usuario.estado === "ATIVA"
                                ? "bloquear"
                                : "desbloquear",
                          })
                        }
                      >
                        {usuario.estado === "ATIVA"
                          ? "Bloquear usuário"
                          : "Desbloquear usuário"}
                      </Button>
                    )}
                  </>
                )}
              </div>
              <SectionTabs
                id="usuario"
                label="Seções do usuário"
                tabs={[
                  { id: "dados", label: "Dados cadastrais" },
                  { id: "historico", label: "Histórico de bloqueios" },
                ]}
                active={detailTab}
                onChange={setDetailTab}
              />
              <section
                role="tabpanel"
                id="usuario-dados-panel"
                aria-labelledby="usuario-dados-tab"
                hidden={detailTab !== "dados"}
                tabIndex={0}
              >
                <Card className="space-y-6 p-6">
                  <h2 className="text-lg font-semibold">Dados cadastrais</h2>
                  <dl className="grid gap-6 sm:grid-cols-2">
                    {[
                      ["Nome", usuario.nome],
                      ["E-mail", usuario.email],
                      [
                        "Filial vinculada",
                        filiais.find((f) => f.id === usuario.filialId)?.nome ??
                          "Filial indisponível",
                      ],
                      ["Perfil", "Operacional"],
                    ].map(([label, value]) => (
                      <div key={label} className="min-w-0 space-y-2">
                        <dt className="text-sm font-medium">{label}</dt>
                        <dd className="break-words rounded-control border border-line bg-subtle px-3 py-3 text-sm">
                          {value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </Card>
              </section>
              <section
                role="tabpanel"
                id="usuario-historico-panel"
                aria-labelledby="usuario-historico-tab"
                hidden={detailTab !== "historico"}
                tabIndex={0}
              >
                {detailTab === "historico" && (
                  <OperacionalHistory
                    key={`${usuario.id}:${usuario.filialId}:${reload}`}
                    empresaId={empresaId}
                    filialId={usuario.filialId}
                    usuarioId={usuario.id}
                  />
                )}
              </section>
              {!filialIdAtiva && (
                <p className="rounded-control border border-line bg-subtle p-4 text-sm">
                  Todas as filiais é somente leitura. Selecione a filial do
                  usuário no cabeçalho para gerenciá-lo.
                </p>
              )}
              {canManageUser && usuario.estado === "PENDENTE_ATIVACAO" && (
                <div className="space-y-3">
                  <Button
                    variant="secondary"
                    disabled={inviting}
                    onClick={() => {
                      setInviteError(null);
                      setCadastroConcluido(false);
                      setCreated(usuario);
                    }}
                  >
                    Solicitar convite
                  </Button>
                  {inviteError && (
                    <p role="alert" className="text-sm text-danger">
                      {inviteError}
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <h1
            id="usuarios-title"
            className="text-[28px] font-semibold leading-[42px]"
          >
            Usuários
          </h1>
          <p className="text-sm text-muted">
            Gerencie os usuários operacionais.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {!filialIdAtiva && <Badge>Somente leitura</Badge>}
            {filialIdAtiva && (
              <Button
                disabled={!canWrite}
                onClick={() => setEditor({ usuario: null })}
              >
                <Plus aria-hidden="true" className="h-4 w-4" />
                Novo usuário
              </Button>
            )}
          </div>
          {!filialIdAtiva && (
            <p
              role="status"
              className="rounded-control border border-line bg-subtle p-4 text-sm"
            >
              Selecione uma filial ativa no cabeçalho para cadastrar ou editar
              usuários e realizar transferências.
            </p>
          )}
          <Card
            aria-busy={list.status === "loading" || undefined}
            className="overflow-hidden"
          >
            <form
              onSubmit={searchSubmit}
              className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-end sm:p-5"
            >
              <div className="min-w-0 flex-1 space-y-2">
                <Label className="sr-only" htmlFor="operacional-busca">
                  Pesquisar por nome ou e-mail
                </Label>
                <div className="relative">
                  <Image
                    src="/assets/usuarios/search.svg"
                    width={18}
                    height={18}
                    alt=""
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
                  />
                  <Input
                    id="operacional-busca"
                    className="pl-10"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    maxLength={254}
                    placeholder="Pesquisar por nome ou e-mail"
                  />
                </div>
              </div>
              <div className="space-y-2 sm:w-64">
                <Label htmlFor="operacional-situacao">Situação</Label>
                <select
                  className="select-control h-10 w-full"
                  id="operacional-situacao"
                  value={query.estado}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === "" || isSituacao(value))
                      navigate({ ...query, estado: value, pagina: 1 });
                  }}
                >
                  <option value="">Todas</option>
                  {Object.entries(situacoesOperacional).map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ),
                  )}
                </select>
              </div>
              <Button type="submit">Buscar</Button>
              {(query.busca || query.estado) && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setSearch("");
                    navigate({ ...query, busca: "", estado: "", pagina: 1 });
                  }}
                >
                  Limpar pesquisa e filtros
                </Button>
              )}
            </form>
            <div>
              {list.status === "loading" && (
                <LoadingState message="Carregando usuários…" />
              )}
              {list.status === "error" && (
                <ErrorState
                  title="Não foi possível carregar os usuários"
                  description={list.message}
                  onRetry={refresh}
                />
              )}
              {page && !page.itens.length && (
                <EmptyState
                  title={
                    query.busca || query.estado
                      ? "Nenhum resultado encontrado"
                      : "Nenhum usuário cadastrado"
                  }
                  description={
                    query.busca || query.estado
                      ? "Nenhum usuário corresponde à pesquisa e aos filtros selecionados."
                      : "Esta filial ainda não possui usuários operacionais."
                  }
                />
              )}
              {page && !!page.itens.length && (
                <Table className="min-w-[48rem]">
                  <TableCaption className="sr-only">
                    Usuários operacionais
                  </TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nome</TableHead>
                      <TableHead mobileFullWidth>E-mail</TableHead>
                      {!filialIdAtiva && <TableHead>Filial</TableHead>}
                      <TableHead>Situação</TableHead>
                      <TableHead mobileRole="actions">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {page.itens.map((u) => (
                      <TableRow key={u.id}>
                        <TableCell className="font-semibold">
                          {u.nome}
                        </TableCell>
                        <TableCell className="text-muted">{u.email}</TableCell>
                        {!filialIdAtiva && (
                          <TableCell>
                            {filiais.find((f) => f.id === u.filialId)?.nome}
                          </TableCell>
                        )}
                        <TableCell>
                          <Situacao usuario={u} />
                        </TableCell>
                        <TableCell>
                          <div className="flex gap-2">
                            <Link
                              id={`consultar-${u.id}`}
                              href={href(query, {
                                id: u.id,
                                filialId: u.filialId,
                              })}
                              className={tableLinkClass}
                              aria-label={`Consultar usuário ${u.nome}`}
                              onClick={(event) =>
                                followLink(event, () => consult(u))
                              }
                            >
                              Consultar
                            </Link>
                            {canWrite &&
                              u.filialId === filialIdAtiva &&
                              u.estado === "PENDENTE_ATIVACAO" && (
                                <Button
                                  variant="ghost"
                                  aria-label={`Solicitar convite para ${u.nome}`}
                                  disabled={inviting}
                                  onClick={() => {
                                    setInviteError(null);
                                    setCadastroConcluido(false);
                                    setCreated(u);
                                  }}
                                >
                                  Solicitar convite
                                </Button>
                              )}
                            {canWrite &&
                              u.filialId === filialIdAtiva &&
                              (u.estado === "ATIVA" ||
                                u.estado === "BLOQUEADA") && (
                                <Button
                                  variant="ghost"
                                  aria-label={`${u.estado === "ATIVA" ? "Bloquear" : "Desbloquear"} usuário ${u.nome}`}
                                  onClick={() =>
                                    setAccessChange({
                                      usuario: u,
                                      acao:
                                        u.estado === "ATIVA"
                                          ? "bloquear"
                                          : "desbloquear",
                                    })
                                  }
                                >
                                  {u.estado === "ATIVA"
                                    ? "Bloquear"
                                    : "Desbloquear"}
                                </Button>
                              )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
            {page && page.total > 0 && (
              <div className="flex flex-col gap-3 border-t border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <p className="text-[13px] text-muted">
                  {page.itens.length
                    ? (query.pagina - 1) * query.limite + 1
                    : 0}
                  –{Math.min(query.pagina * query.limite, page.total)} de{" "}
                  {page.total} usuários
                </p>
                <Pagination className="w-auto justify-start sm:justify-end">
                  <PaginationContent>
                    <PaginationItem>
                      <PaginationPrevious
                        disabled={query.pagina <= 1}
                        onClick={() =>
                          navigate({ ...query, pagina: query.pagina - 1 })
                        }
                      />
                    </PaginationItem>
                    <PaginationItem>
                      <span
                        aria-current="page"
                        className="rounded-lg bg-subtle px-4 py-2 text-xs text-muted"
                      >
                        {query.pagina}
                      </span>
                    </PaginationItem>
                    <PaginationItem>
                      <PaginationNext
                        disabled={query.pagina >= pages}
                        onClick={() =>
                          navigate({ ...query, pagina: query.pagina + 1 })
                        }
                      />
                    </PaginationItem>
                  </PaginationContent>
                </Pagination>
              </div>
            )}
          </Card>
        </>
      )}
      {accessChange && canWrite && filialIdAtiva && (
        <OperacionalAccess
          empresaId={empresaId}
          filialId={filialIdAtiva}
          usuario={accessChange.usuario}
          acao={accessChange.acao}
          onClose={() => {
            setAccessChange(null);
            refresh();
          }}
          onChanged={() => {
            const bloqueio = accessChange.acao === "bloquear";
            setAccessChange(null);
            refresh();
            notify({
              type: "success",
              title: bloqueio ? "Usuário bloqueado" : "Usuário desbloqueado",
              message: bloqueio
                ? "O acesso foi bloqueado e as sessões atuais foram encerradas."
                : "O usuário poderá entrar novamente se estiver habilitado. As sessões anteriores não foram restauradas.",
            });
          }}
        />
      )}
      {editor && canWrite && filialIdAtiva && (
        <OperacionalEditor
          empresaId={empresaId}
          filialId={filialIdAtiva}
          nomeFilial={nomeFilial}
          usuario={editor.usuario}
          onClose={() => setEditor(null)}
          onSaved={(item, isCreated) => {
            setEditor(null);
            refresh();
            if (isCreated) {
              setCadastroConcluido(true);
              setCreated(item);
              setInviteError(null);
            } else
              notify({
                type: "success",
                title: "Dados atualizados",
                message: "Os dados do usuário foram salvos.",
              });
          }}
        />
      )}
      {transfer && canWrite && filialIdAtiva && (
        <OperacionalTransfer
          empresaId={empresaId}
          filialId={filialIdAtiva}
          filiais={filiais}
          usuario={transfer}
          onClose={() => setTransfer(null)}
          onTransferred={(item) => {
            setTransfer(null);
            back();
            refresh();
            notify({
              type: "success",
              title: "Transferência concluída",
              message: `Usuário vinculado à filial ${filiais.find((f) => f.id === item.filialId)?.nome ?? "de destino"}. As sessões anteriores foram revogadas e o histórico foi preservado.`,
            });
          }}
        />
      )}
      {created && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !inviteGuard.current) setCreated(null);
          }}
        >
          <DialogContent
            className="max-w-[600px]"
            onInteractOutside={(e) => {
              if (inviting) e.preventDefault();
            }}
          >
            <DialogHeader>
              <DialogTitle>
                {cadastroConcluido ? "Usuário cadastrado" : "Solicitar convite"}
              </DialogTitle>
              <DialogDescription>
                {created.nome} · Filial {nomeFilial}
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-4">
              <Situacao usuario={created} />
              <p className="break-all text-sm">{created.email}</p>
              <p className="rounded-control border border-line bg-subtle p-4 text-sm">
                {cadastroConcluido
                  ? "Nenhum convite foi solicitado no cadastro. Solicite o convite para que o usuário receba o link de ativação."
                  : "Confirme a solicitação de convite para este e-mail. Uma nova tentativa de envio invalida o link anterior."}
              </p>
              {inviteError && (
                <p role="alert" className="text-sm text-danger">
                  {inviteError}
                </p>
              )}
            </DialogBody>
            <DialogFooter>
              <Button
                variant="secondary"
                disabled={inviting}
                onClick={() => setCreated(null)}
              >
                Voltar para usuários
              </Button>
              <Button
                loading={inviting}
                disabled={!canWrite}
                onClick={() => invite(created)}
              >
                Solicitar convite
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
