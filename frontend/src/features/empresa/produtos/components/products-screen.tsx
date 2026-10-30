"use client";

import { useToast } from "@/components/ui/toast";

import { useFeedbackState } from "@/components/ui/use-feedback-state";

import { Plus, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import type { Categoria } from "../../categorias/model/categoria";
import { ProductEditor } from "./product-editor";
import { ProductBulkImport } from "./product-bulk-import";
import { exportarCatalogo } from "../services/importacao-service";
import { catalogoMutationMessage } from "../services/catalogo-actions-service";
import { ProductUnits } from "./product-units";
import { ProductDelete } from "./product-delete";
import type { Produto } from "../model/produto";
import {
  formatarPreco,
  produtosSearchParams,
  readProdutosQuery,
  rotuloCondicao,
  totalPages,
  type ProdutoCondicao,
  type ProdutosPage,
  type ProdutosQuery,
} from "../model/produto";
import {
  CatalogoRequestError,
  listarCategorias,
  listarProdutos,
} from "../services/catalogo-service";

type DataView<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; data: T }
  | { status: "error"; message: string }
  | { status: "forbidden" };

function viewError(
  error: unknown,
): Exclude<DataView<never>, { status: "idle" | "loading" | "success" }> {
  if (error instanceof CatalogoRequestError && error.kind === "forbidden") {
    return { status: "forbidden" };
  }
  return {
    status: "error",
    message:
      error instanceof CatalogoRequestError && error.kind === "invalid"
        ? "Confira os filtros informados e tente novamente."
        : "Não foi possível consultar o catálogo. Tente novamente em instantes.",
  };
}

function conditionTone(
  condition: ProdutoCondicao | null,
): "success" | "info" | "neutral" {
  if (condition === "NOVO") return "success";
  if (condition === "SEMINOVO") return "info";
  return "neutral";
}

export function ProductsScreen({
  empresaId,
  filialIdVinculada,
  initialQuery,
  perfil,
}: {
  empresaId: string;
  filialIdVinculada: string | null;
  initialQuery: ProdutosQuery;
  perfil: PerfilEmpresa;
}) {
  const notify = useToast();
  const router = useRouter();
  const [importando, setImportando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [erroExportacao, setErroExportacao] = useFeedbackState<string | null>(null, "error");
  const exportGuard = useRef(false);
  const [query, setQuery] = useState(initialQuery);
  const [search, setSearch] = useState(initialQuery.busca);
  const [categoriaId, setCategoriaId] = useState(initialQuery.categoriaId);
  const [condicao, setCondicao] = useState<ProdutoCondicao | "">(
    initialQuery.condicao,
  );
  const [retry, setRetry] = useState(0);
  const [editor, setEditor] = useState<{ produto: Produto | null } | null>(
    null,
  );
  const [units, setUnits] = useState<Produto | null>(null);
  const [deleting, setDeleting] = useState<Produto | null>(null);
  const [success, setSuccess] = useFeedbackState<string | null>(null, "success");
  const [categories, setCategories] = useState<DataView<readonly Categoria[]>>(
    initialQuery.filialId ? { status: "loading" } : { status: "idle" },
  );
  const [products, setProducts] = useState<DataView<ProdutosPage>>(
    initialQuery.filialId ? { status: "loading" } : { status: "idle" },
  );
  const productRequest = useRef(0);

  useEffect(() => {
    const onPopState = () => {
      setEditor(null);
      setImportando(false);
      setUnits(null);
      setDeleting(null);
      setSuccess(null);
      const restored = readProdutosQuery(
        new URLSearchParams(window.location.search),
        perfil === "OPERACIONAL" ? (filialIdVinculada ?? undefined) : undefined,
      );
      setQuery(restored);
      setSearch(restored.busca);
      setCategoriaId(restored.categoriaId);
      setCondicao(restored.condicao);
      setProducts(
        restored.filialId ? { status: "loading" } : { status: "idle" },
      );
      if (restored.filialId !== query.filialId) {
        setCategories(
          restored.filialId ? { status: "loading" } : { status: "idle" },
        );
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [filialIdVinculada, perfil, query.filialId, setSuccess]);

  useEffect(() => {
    if (!query.filialId) {
      return;
    }
    const controller = new AbortController();
    listarCategorias(empresaId, query.filialId, controller.signal).then(
      (data) => setCategories({ status: "success", data }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        if (
          error instanceof CatalogoRequestError &&
          error.kind === "unauthenticated"
        ) {
          router.replace("/login");
          return;
        }
        setCategories(viewError(error));
      },
    );
    return () => controller.abort();
  }, [empresaId, query.filialId, retry, router]);

  useEffect(() => {
    if (!query.filialId) {
      return;
    }
    const controller = new AbortController();
    const requestId = ++productRequest.current;
    listarProdutos(empresaId, query, controller.signal).then(
      (data) => {
        if (requestId === productRequest.current) {
          setProducts({ status: "success", data });
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted || requestId !== productRequest.current)
          return;
        if (
          error instanceof CatalogoRequestError &&
          error.kind === "unauthenticated"
        ) {
          router.replace("/login");
          return;
        }
        setProducts(viewError(error));
      },
    );
    return () => controller.abort();
  }, [empresaId, query, retry, router]);

  function navigate(next: ProdutosQuery) {
    setProducts(next.filialId ? { status: "loading" } : { status: "idle" });
    setQuery(next);
    const params = produtosSearchParams(next);
    if (perfil === "OPERACIONAL") params.delete("filialId");
    const url = new URL(window.location.href);
    url.search = params.toString();
    window.history.pushState(null, "", url);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate({ ...query, busca: search, categoriaId, condicao, pagina: 1 });
  }

  function clearFilters() {
    setSearch("");
    setCategoriaId("");
    setCondicao("");
    navigate({ ...query, busca: "", categoriaId: "", condicao: "", pagina: 1 });
  }

  const page = products.status === "success" ? products.data : null;
  const categoryItems = categories.status === "success" ? categories.data : [];
  const categoryNames = new Map(
    categoryItems.map((category) => [category.id, category.nome]),
  );
  const numberOfPages = page ? totalPages(page.total, page.limite) : 0;
  const firstPageButton = Math.max(
    1,
    Math.min(query.pagina - 2, numberOfPages - 4),
  );
  const error =
    categories.status === "error"
      ? categories
      : products.status === "error"
        ? products
        : null;
  const forbidden =
    categories.status === "forbidden" || products.status === "forbidden";
  const loading =
    !error &&
    !forbidden &&
    (categories.status === "loading" || products.status === "loading");

  return (
    <section className="space-y-6" aria-labelledby="products-title">
      <header>
        <h1
          className="mt-1 text-2xl font-bold tracking-tight text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-strong sm:text-[2rem]"
          id="products-title"
          tabIndex={-1}
        >
          Produtos
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Consulte o catálogo da filial ativa. Categorias pertencem à empresa e
          preços pertencem à filial.
        </p>
      </header>

      {success && (
        <p role="status" className="text-sm text-success">
          {success}
        </p>
      )}
      {query.filialId &&
        categories.status === "success" &&
        products.status === "success" &&
        !forbidden && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={!categoryItems.length}
                onClick={() => {
                  setSuccess(null);
                  setEditor({ produto: null });
                }}
              >
                <Plus aria-hidden="true" className="h-4 w-4" />
                Novo produto
              </Button>
              <Button
                id="bulk-import-button"
                variant="secondary"
                onClick={() => {
                  setSuccess(null);
                  setImportando(true);
                }}
              >
                Cadastrar em lote
              </Button>
              <Button
                variant="secondary"
                disabled={exportando}
                aria-busy={exportando}
                onClick={async () => {
                  if (exportGuard.current) return;
                  exportGuard.current = true;
                  setExportando(true);
                  setErroExportacao(null);
                  try {
                    await exportarCatalogo(empresaId, query.filialId!);
                    notify({ type: "success", title: "Arquivo CSV preparado", message: "A exportação do catálogo foi gerada." });
                  } catch (error) {
                    if (
                      error instanceof CatalogoRequestError &&
                      error.kind === "unauthenticated"
                    )
                      { notify({ type: "error", title: "Sessão encerrada", message: "Entre novamente para continuar." }); router.replace("/login"); }
                    else setErroExportacao(catalogoMutationMessage(error));
                  } finally {
                    exportGuard.current = false;
                    setExportando(false);
                  }
                }}
              >
                {exportando ? "Exportando…" : "Exportar catálogo CSV"}
              </Button>
            </div>
            {erroExportacao && (
              <p role="alert" className="text-sm text-danger">
                {erroExportacao}
              </p>
            )}
            {!categoryItems.length && (
              <p className="text-sm text-muted">
                O administrador precisa cadastrar uma categoria antes do
                primeiro produto.
              </p>
            )}
          </div>
        )}

      {!query.filialId ? (
        <Card className="p-5 sm:p-8">
          <EmptyState
            title="Selecione uma filial para consultar produtos"
            description=""
          />
        </Card>
      ) : (
        <Card aria-busy={loading || undefined} className="overflow-hidden">
          <form
            className="grid gap-4 border-b border-line p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(11rem,1fr)_minmax(10rem,1fr)_auto_auto] sm:items-end sm:p-5"
            onSubmit={submit}
          >
            <div className="space-y-2">
              <Label htmlFor="product-search">Produto</Label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                />
                <Input
                  className="pl-10"
                  id="product-search"
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Nome, marca, modelo ou código"
                  type="search"
                  value={search}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="product-category">Categoria</Label>
              <select
                className="select-control h-10 w-full"
                disabled={categories.status !== "success"}
                id="product-category"
                onChange={(event) => setCategoriaId(event.target.value)}
                value={categoriaId}
              >
                <option value="">Todas</option>
                {categoryItems.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.nome}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="product-condition">Condição</Label>
              <select
                className="select-control h-10 w-full"
                id="product-condition"
                onChange={(event) =>
                  setCondicao(event.target.value as ProdutoCondicao | "")
                }
                value={condicao}
              >
                <option value="">Todas</option>
                <option value="NOVO">Novo</option>
                <option value="SEMINOVO">Seminovo</option>
              </select>
            </div>
            <Button type="submit">Buscar</Button>
            <Button onClick={clearFilters} type="button" variant="ghost">
              Limpar filtros
            </Button>
          </form>

          {loading && <LoadingState message="Carregando produtos…" />}
          {error && (
            <ErrorState
              description={error.message}
              onRetry={() => {
                setCategories({ status: "loading" });
                setProducts({ status: "loading" });
                setRetry((value) => value + 1);
              }}
              title="Não foi possível carregar os produtos"
            />
          )}
          {forbidden && (
            <section className="p-8" role="alert">
              <h2 className="text-lg font-semibold text-ink">Acesso negado</h2>
              <p className="mt-2 text-sm text-muted">
                A filial não está disponível para este perfil. Selecione outro
                contexto ou atualize sua sessão.
              </p>
            </section>
          )}
          {page &&
            categories.status === "success" &&
            !loading &&
            !error &&
            !forbidden &&
            (page.itens.length === 0 ? (
              <div className="p-5 sm:p-8">
                <EmptyState
                  title={
                    page.total === 0 &&
                    !query.busca &&
                    !query.categoriaId &&
                    !query.condicao
                      ? "Nenhum produto cadastrado nesta filial"
                      : "Nenhum produto encontrado"
                  }
                  description="Revise os filtros ou tente uma busca diferente."
                />
              </div>
            ) : (
              <Table className="min-w-[48rem]">
                <TableCaption className="sr-only">
                  Produtos da filial selecionada
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Produto</TableHead>
                    <TableHead>Categoria</TableHead>
                    <TableHead>Condição</TableHead>
                    <TableHead>Preço de venda</TableHead>
                    <TableHead>Código de barras</TableHead>
                    <TableHead>Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {page.itens.map((produto) => (
                    <TableRow key={produto.id}>
                      <TableCell>
                        <p className="font-semibold text-ink">{produto.nome}</p>
                        {(produto.marca || produto.modelo) && (
                          <p className="mt-0.5 text-xs text-muted">
                            {[produto.marca, produto.modelo]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        {categoryNames.get(produto.categoriaId) ??
                          "Categoria indisponível"}
                      </TableCell>
                      <TableCell>
                        <Badge tone={conditionTone(produto.condicao)}>
                          {rotuloCondicao(produto.condicao)}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-semibold">
                        {formatarPreco(produto.precoVenda)}
                      </TableCell>
                      <TableCell className="text-muted">
                        {produto.codigoBarras ?? "Não informado"}
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-2">
                          <Button
                            variant="ghost"
                            aria-label={`Editar ${produto.nome}`}
                            onClick={() => {
                              setSuccess(null);
                              setEditor({ produto });
                            }}
                          >
                            Editar
                          </Button>
                          {produto.controleEstoque === "UNIDADES" && (
                            <Button
                              variant="ghost"
                              aria-label={`Unidades de ${produto.nome}`}
                              onClick={() => setUnits(produto)}
                            >
                              Unidades
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            aria-label={`Excluir ${produto.nome}`}
                            onClick={() => {
                              setSuccess(null);
                              setDeleting(produto);
                            }}
                          >
                            Excluir
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ))}

          {page &&
            page.total > 0 &&
            categories.status === "success" &&
            !loading &&
            !error &&
            !forbidden && (
              <div className="flex flex-col gap-3 border-t border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <p className="text-xs text-muted">
                  Exibindo {page.itens.length} de {page.total} produtos · Página{" "}
                  {page.pagina} de {numberOfPages}
                </p>
                {(numberOfPages > 1 || query.pagina > 1) && (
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
                      {Array.from(
                        { length: Math.min(5, numberOfPages) },
                        (_, index) => firstPageButton + index,
                      ).map((number) => (
                        <PaginationItem key={number}>
                          <PaginationPage
                            isActive={number === query.pagina}
                            onClick={() =>
                              navigate({ ...query, pagina: number })
                            }
                            page={number}
                          />
                        </PaginationItem>
                      ))}
                      <PaginationItem>
                        <PaginationNext
                          disabled={query.pagina >= numberOfPages}
                          onClick={() =>
                            navigate({ ...query, pagina: query.pagina + 1 })
                          }
                        />
                      </PaginationItem>
                    </PaginationContent>
                  </Pagination>
                )}
              </div>
            )}
        </Card>
      )}
      {editor && query.filialId && (
        <ProductEditor
          empresaId={empresaId}
          filialId={query.filialId}
          produto={editor.produto}
          categorias={categoryItems}
          onClose={() => setEditor(null)}
          onSaved={(produto) => {
            setEditor(null);
            setSuccess(`Produto “${produto.nome}” salvo com sucesso.`);
            setRetry((n) => n + 1);
          }}
        />
      )}
      {importando && query.filialId && (
        <ProductBulkImport
          key={query.filialId}
          empresaId={empresaId}
          filialId={query.filialId}
          onClose={() => setImportando(false)}
          onImported={(message) => {
            setImportando(false);
            setSuccess(message);
            setRetry((n) => n + 1);
          }}
        />
      )}
      {units && query.filialId && (
        <ProductUnits
          empresaId={empresaId}
          filialId={query.filialId}
          produto={units}
          onClose={() => setUnits(null)}
        />
      )}
      {deleting && query.filialId && (
        <ProductDelete
          empresaId={empresaId}
          filialId={query.filialId}
          produto={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            setSuccess(`Produto “${deleting.nome}” excluído com sucesso.`);
            setProducts({ status: "loading" });
            if (page?.itens.length === 1 && query.pagina > 1)
              navigate({ ...query, pagina: query.pagina - 1 });
            else setRetry((n) => n + 1);
          }}
        />
      )}
    </section>
  );
}
