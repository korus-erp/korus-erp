"use client";

import { useToast } from "@/components/ui/toast";
import { useFeedbackState } from "@/components/ui/use-feedback-state";

import { Pencil, Plus, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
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
import type { PerfilEmpresa } from "../../shell/model/empresa-context";
import {
  categoriasSearchParams,
  formatarDataCategoria,
  readCategoriasQuery,
  totalPaginasCategorias,
  type Categoria,
  type CategoriasPage,
  type CategoriasQuery,
} from "../model/categoria";
import {
  CategoriaRequestError,
  criarCategoria,
  editarCategoria,
  listarCategoriasPage,
} from "../services/categoria-service";

type View =
  | { status: "loading" }
  | { status: "success"; page: CategoriasPage }
  | { status: "error"; message: string }
  | { status: "forbidden" };

type Editor =
  | { kind: "create"; nome: string }
  | { kind: "edit"; categoria: Categoria; nome: string };

function listError(error: unknown): Exclude<View, { status: "loading" | "success" }> {
  if (error instanceof CategoriaRequestError && error.kind === "forbidden") {
    return { status: "forbidden" };
  }
  return {
    status: "error",
    message: error instanceof CategoriaRequestError && error.kind === "invalid"
      ? "Confira os filtros informados e tente novamente."
      : "Não foi possível consultar as categorias. Tente novamente em instantes.",
  };
}

function mutationError(error: unknown, editing: boolean): string {
  if (!(error instanceof CategoriaRequestError)) {
    return "Não foi possível salvar a categoria. Tente novamente.";
  }
  if (error.kind === "invalid") return "Informe um nome válido para a categoria.";
  if (error.kind === "forbidden") {
    return "Seu perfil ou a filial selecionada não permite esta alteração.";
  }
  if (error.kind === "not-found" && editing) {
    return "A categoria não foi encontrada. Atualize a lista e tente novamente.";
  }
  if (error.kind === "conflict") {
    return "A categoria foi alterada por outra operação. Revise os dados e tente novamente.";
  }
  return "Não foi possível salvar a categoria. Tente novamente.";
}

export function CategoriesScreen({
  empresaId,
  filialIdAtiva,
  initialQuery,
  perfil,
}: {
  empresaId: string;
  filialIdAtiva: string | null;
  initialQuery: CategoriasQuery;
  perfil: PerfilEmpresa;
}) {
  const notify = useToast();
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  const [search, setSearch] = useState(initialQuery.busca);
  const [view, setView] = useState<View>({ status: "loading" });
  const [reload, setReload] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useFeedbackState<string | null>(null, "error");
  const [successMessage, setSuccessMessage] = useFeedbackState<string | null>(null, "success");
  const requestId = useRef(0);
  const submitGuard = useRef(false);
  const canManage = perfil === "ADMINISTRADOR";
  const mutationEnabled = canManage && filialIdAtiva !== null;
  const listFilialId = perfil === "OPERACIONAL" ? filialIdAtiva : null;

  useEffect(() => {
    const onPopState = () => {
      const restored = readCategoriasQuery(new URLSearchParams(window.location.search));
      setQuery(restored);
      setSearch(restored.busca);
      setView({ status: "loading" });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const currentRequest = ++requestId.current;
    listarCategoriasPage(
      empresaId,
      listFilialId,
      query,
      controller.signal,
    ).then(
      (page) => {
        if (currentRequest === requestId.current) {
          setView({ status: "success", page });
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted || currentRequest !== requestId.current) return;
        if (error instanceof CategoriaRequestError && error.kind === "unauthenticated") {
          router.replace("/login");
          return;
        }
        setView(listError(error));
      },
    );
    return () => controller.abort();
  }, [empresaId, listFilialId, query, reload, router]);

  function navigate(next: CategoriasQuery) {
    setView({ status: "loading" });
    setQuery(next);
    const params = categoriasSearchParams(next);
    if (perfil === "ADMINISTRADOR" && filialIdAtiva) {
      params.set("filialId", filialIdAtiva);
    }
    const url = new URL(window.location.href);
    url.search = params.toString();
    window.history.pushState(null, "", url);
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate({ ...query, busca: search, pagina: 1 });
  }

  function clearSearch() {
    setSearch("");
    navigate({ ...query, busca: "", pagina: 1 });
  }

  function openCreate() {
    if (!mutationEnabled) return;
    setSuccessMessage(null);
    setFormError(null);
    setEditor({ kind: "create", nome: "" });
  }

  function openEdit(categoria: Categoria) {
    if (!mutationEnabled) return;
    setSuccessMessage(null);
    setFormError(null);
    setEditor({ kind: "edit", categoria, nome: categoria.nome });
  }

  async function submitCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !filialIdAtiva || submitGuard.current) return;
    const nome = editor.nome.trim();
    if (!nome) {
      setFormError("Informe o nome da categoria.");
      return;
    }
    submitGuard.current = true;
    setSaving(true);
    setFormError(null);
    try {
      const categoria = editor.kind === "create"
        ? await criarCategoria(empresaId, filialIdAtiva, { nome })
        : await editarCategoria(
            empresaId,
            filialIdAtiva,
            editor.categoria.id,
            { nome },
          );
      setEditor(null);
      setSuccessMessage(
        editor.kind === "create"
          ? `Categoria “${categoria.nome}” criada com sucesso.`
          : `Categoria “${categoria.nome}” atualizada com sucesso.`,
      );
      setView({ status: "loading" });
      setReload((value) => value + 1);
    } catch (error) {
      if (error instanceof CategoriaRequestError && error.kind === "unauthenticated") {
        notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar esta operação." });
        router.replace("/login");
      } else {
        setFormError(mutationError(error, editor.kind === "edit"));
      }
    } finally {
      submitGuard.current = false;
      setSaving(false);
    }
  }

  const page = view.status === "success" ? view.page : null;
  const numberOfPages = page
    ? totalPaginasCategorias(page.total, page.limite)
    : 0;
  const firstPageButton = Math.max(
    1,
    Math.min(query.pagina - 2, numberOfPages - 4),
  );

  return (
    <section className="space-y-6" aria-labelledby="categories-title">
      <header>
        <div>
          <h1
            className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-[2rem]"
            id="categories-title"
          >
            Categorias
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Categorias são compartilhadas por toda a empresa e podem ser usadas
            nos produtos de suas filiais.
          </p>
        </div>
      </header>
        {canManage && (
          <div>
          <Button
            aria-describedby={!mutationEnabled ? "category-context-help" : undefined}
            disabled={!mutationEnabled}
            onClick={openCreate}
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            Nova categoria
          </Button>
          </div>
        )}

      {canManage && !mutationEnabled && (
        <p
          className="rounded-control border border-line bg-subtle px-4 py-3 text-sm text-muted"
          id="category-context-help"
          role="status"
        >
          Selecione uma filial ativa no cabeçalho para criar ou editar. A categoria
          continuará pertencendo à empresa inteira.
        </p>
      )}

      {successMessage && (
        <div
          className="rounded-control border border-success bg-success-soft px-4 py-3 text-sm font-medium text-ink"
          role="status"
        >
          {successMessage}
        </div>
      )}

      <Card aria-busy={view.status === "loading" || undefined} className="overflow-hidden">
        <form
          className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-end sm:p-5"
          onSubmit={submitSearch}
        >
          <div className="min-w-0 flex-1 space-y-2">
            <Label htmlFor="category-search">Categoria</Label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              />
              <Input
                className="pl-10"
                id="category-search"
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por nome"
                type="search"
                value={search}
              />
            </div>
          </div>
          <Button type="submit">Buscar</Button>
          <Button onClick={clearSearch} type="button" variant="ghost">
            Limpar busca
          </Button>
        </form>

        {view.status === "loading" && (
          <LoadingState message="Carregando categorias…" />
        )}
        {view.status === "error" && (
          <ErrorState
            description={view.message}
            onRetry={() => {
              setView({ status: "loading" });
              setReload((value) => value + 1);
            }}
            title="Não foi possível carregar as categorias"
          />
        )}
        {view.status === "forbidden" && (
          <section className="p-8" role="alert">
            <h2 className="text-lg font-semibold text-ink">Acesso negado</h2>
            <p className="mt-2 text-sm text-muted">
              Seu perfil não permite consultar as categorias desta empresa.
            </p>
          </section>
        )}
        {page && page.itens.length === 0 && (
          <div className="p-5 sm:p-8">
            <EmptyState
              description={query.busca
                ? "Revise a busca ou tente um nome diferente."
                : "As categorias criadas para a empresa aparecerão aqui."}
              title={query.busca
                ? "Nenhuma categoria encontrada"
                : "Nenhuma categoria cadastrada"}
            />
          </div>
        )}
        {page && page.itens.length > 0 && (
          <Table className="min-w-[36rem]">
            <TableCaption className="sr-only">
              Categorias cadastradas para a empresa
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>Atualizada em</TableHead>
                {canManage && <TableHead className="text-right">Ações</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.itens.map((categoria) => (
                <TableRow key={categoria.id}>
                  <TableCell className="font-semibold">{categoria.nome}</TableCell>
                  <TableCell className="text-muted">
                    {formatarDataCategoria(categoria.updatedAt)}
                  </TableCell>
                  {canManage && (
                    <TableCell className="text-right">
                      <Button
                        aria-label={`Editar categoria ${categoria.nome}`}
                        disabled={!mutationEnabled}
                        onClick={() => openEdit(categoria)}
                        size="sm"
                        variant="ghost"
                      >
                        <Pencil aria-hidden="true" className="h-4 w-4" />
                        Editar
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {page && page.total > 0 && (
          <div className="flex flex-col gap-3 border-t border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <p className="text-xs text-muted">
              Exibindo {page.itens.length} de {page.total} categorias · Página {page.pagina} de {numberOfPages}
            </p>
            {(numberOfPages > 1 || query.pagina > 1) && (
              <Pagination className="w-auto justify-start sm:justify-end">
                <PaginationContent>
                  <PaginationItem>
                    <PaginationPrevious
                      disabled={query.pagina <= 1}
                      onClick={() => navigate({ ...query, pagina: query.pagina - 1 })}
                    />
                  </PaginationItem>
                  {Array.from(
                    { length: Math.min(5, numberOfPages) },
                    (_, index) => firstPageButton + index,
                  ).map((number) => (
                    <PaginationItem key={number}>
                      <PaginationPage
                        isActive={number === query.pagina}
                        onClick={() => navigate({ ...query, pagina: number })}
                        page={number}
                      />
                    </PaginationItem>
                  ))}
                  <PaginationItem>
                    <PaginationNext
                      disabled={query.pagina >= numberOfPages}
                      onClick={() => navigate({ ...query, pagina: query.pagina + 1 })}
                    />
                  </PaginationItem>
                </PaginationContent>
              </Pagination>
            )}
          </div>
        )}
      </Card>

      <Dialog
        onOpenChange={(open) => {
          if (!open && !saving) {
            setEditor(null);
            setFormError(null);
          }
        }}
        open={editor !== null}
      >
        <DialogContent>
          <form onSubmit={submitCategory}>
            <DialogHeader>
              <DialogTitle>
                {editor?.kind === "edit" ? "Editar categoria" : "Nova categoria"}
              </DialogTitle>
              <DialogDescription>
                A categoria ficará disponível para os produtos de todas as filiais da empresa.
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <div className="space-y-2">
                <Label htmlFor="category-name">Nome</Label>
                <Input
                  aria-describedby={formError ? "category-form-error" : undefined}
                  aria-invalid={!!formError || undefined}
                  disabled={saving}
                  id="category-name"
                  onChange={(event) => {
                    const nome = event.target.value;
                    setEditor((current) => current ? { ...current, nome } : null);
                    if (formError) setFormError(null);
                  }}
                  required
                  value={editor?.nome ?? ""}
                />
                {formError && (
                  <p
                    className="text-sm text-danger"
                    id="category-form-error"
                    role="alert"
                  >
                    {formError}
                  </p>
                )}
              </div>
            </DialogBody>
            <DialogFooter>
              <Button
                disabled={saving}
                onClick={() => {
                  setEditor(null);
                  setFormError(null);
                }}
                type="button"
                variant="secondary"
              >
                Cancelar
              </Button>
              <Button loading={saving} type="submit">
                {editor?.kind === "edit" ? "Salvar alterações" : "Criar categoria"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
