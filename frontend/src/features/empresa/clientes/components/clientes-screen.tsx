"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { MoreHorizontal, Plus } from "lucide-react";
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
import { PageTitle } from "@/components/ui/page-title";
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
import { documentoClienteValido } from "@/features/empresa/model/documento-cliente";
import {
  consultaInicial,
  documentoFormatado,
  filtrosClientes,
  pareceDadoCadastral,
  type ClienteDetalhe,
  type ClienteResumo,
  type ConsultaClientes,
  type PaginaClientes,
} from "../model/cliente";
import {
  cadastrarCliente,
  ClientesRequestError,
  consultarCliente,
  editarCliente,
  listarClientes,
} from "../services/clientes-http";
import { ClienteForm } from "./cliente-form";

type TipoCadastro = "detalhe" | "editar";

type DialogState =
  | { tipo: "carregando" }
  | { tipo: "erro"; mensagem: string }
  | { tipo: "criar" }
  | { tipo: TipoCadastro; cliente: ClienteDetalhe };

type Lista =
  | { status: "carregando" }
  | { status: "erro"; mensagem: string }
  | { status: "pronta"; dados: PaginaClientes };

function AcoesCliente({ cliente, filialId, vendasHabilitadas, abrirCadastro }: {
  cliente: ClienteResumo;
  filialId: string | null;
  vendasHabilitadas: boolean;
  abrirCadastro: (id: string, tipo: TipoCadastro, origem: HTMLButtonElement | null) => void;
}) {
  const menu = useRef<HTMLButtonElement>(null);
  const identificacao = cliente.nome ?? documentoFormatado(cliente);
  return (
    <div className="flex flex-wrap items-center gap-3 xl:justify-end">
      <Button
        className="min-h-11"
        variant="secondary"
        aria-label={filialId ? `Editar ${identificacao}` : `Ver detalhes de ${identificacao}`}
        onClick={(event) => abrirCadastro(cliente.id, filialId ? "editar" : "detalhe", event.currentTarget)}
      >
        {filialId ? "Editar" : "Ver detalhes"}
      </Button>
      {filialId && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={menu}
              aria-label={`Mais ações para ${identificacao}`}
              className="min-h-11 min-w-11"
              size="icon"
              variant="ghost"
            >
              <MoreHorizontal aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => abrirCadastro(cliente.id, "detalhe", menu.current)}>
              Ver detalhes
            </DropdownMenuItem>
            {vendasHabilitadas && (
              <DropdownMenuItem asChild>
                <Link href={`/app/vendas/nova?filialId=${filialId}&selecaoCliente=${cliente.id}`}>
                  Usar cliente no PDV
                </Link>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

export function ClientesScreen({
  empresaId,
  filialId,
  initialQuery,
  vendasHabilitadas,
}: {
  empresaId: string;
  filialId: string | null;
  initialQuery: ConsultaClientes;
  vendasHabilitadas: boolean;
}) {
  const toast = useToast();
  const [consulta, setConsulta] = useState(initialQuery);
  const [busca, setBusca] = useState(initialQuery.busca);
  const [documento, setDocumento] = useState("");
  const [erroBusca, setErroBusca] = useState(false);
  const [erroDocumento, setErroDocumento] = useState(false);
  const [lista, setLista] = useState<Lista>({ status: "carregando" });
  const [revisao, setRevisao] = useState(0);
  const [dialog, setDialog] = useState<DialogState>();
  const campoBusca = useRef<HTMLInputElement>(null);
  const origemDialogo = useRef<HTMLButtonElement | null>(null);
  const detalhe = useRef<AbortController | null>(null);
  const salvando = useRef(false);
  const ctx = { empresaId, filialId };

  useEffect(() => {
    const controller = new AbortController();
    listarClientes({ empresaId, filialId }, consulta, controller.signal).then(
      (dados) => {
        if (!controller.signal.aborted) setLista({ status: "pronta", dados });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setLista({
            status: "erro",
            mensagem:
              error instanceof ClientesRequestError && error.code === "MODULE_DISABLED"
                ? "O módulo Clientes está desabilitado para esta empresa."
                : "Não foi possível consultar os clientes.",
          });
      },
    );
    return () => controller.abort();
  }, [empresaId, filialId, consulta, revisao]);

  useEffect(() => {
    function restaurar() {
      const query = consultaInicial(new URLSearchParams(window.location.search));
      setBusca(query.busca);
      setDocumento("");
      setErroBusca(false);
      setErroDocumento(false);
      setConsulta(query);
      setLista({ status: "carregando" });
    }
    window.addEventListener("popstate", restaurar);
    return () => {
      window.removeEventListener("popstate", restaurar);
      detalhe.current?.abort();
    };
  }, []);

  function atualizar(query: ConsultaClientes) {
    const url = new URL(window.location.href);
    url.searchParams.delete("busca");
    url.searchParams.delete("pagina");
    filtrosClientes(query).forEach((value, key) => url.searchParams.set(key, value));
    if (url.href !== window.location.href) window.history.pushState(null, "", url);
    setLista({ status: "carregando" });
    setConsulta(query);
  }

  function recarregar() {
    setLista({ status: "carregando" });
    setRevisao((value) => value + 1);
  }

  function fechar() {
    if (salvando.current) return;
    detalhe.current?.abort();
    setDialog(undefined);
  }

  async function mostrarCadastro(id: string, tipo: TipoCadastro, origem: HTMLButtonElement | null) {
    detalhe.current?.abort();
    const controller = new AbortController();
    detalhe.current = controller;
    origemDialogo.current = origem;
    setDialog({ tipo: "carregando" });
    try {
      const cliente = await consultarCliente(ctx, id, controller.signal);
      if (!controller.signal.aborted) setDialog({ tipo, cliente });
    } catch {
      if (!controller.signal.aborted)
        setDialog({ tipo: "erro", mensagem: "Não foi possível consultar o cliente." });
    }
  }

  function pesquisar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nome = busca.trim();
    const documentoDigitado = documento.trim();
    const nomeInvalido = pareceDadoCadastral(nome);
    const documentoInvalido = !!documentoDigitado && !documentoClienteValido(documentoDigitado);
    setErroBusca(nomeInvalido);
    setErroDocumento(documentoInvalido);
    if (nomeInvalido || documentoInvalido) return;
    atualizar({ pagina: 1, busca: nome, documento: documentoDigitado });
  }

  function limparFiltros() {
    setBusca("");
    setDocumento("");
    setErroBusca(false);
    setErroDocumento(false);
    atualizar({ pagina: 1, busca: "" });
  }

  const pagina = lista.status === "pronta" ? lista.dados : undefined;
  const cliente = dialog && "cliente" in dialog ? dialog.cliente : undefined;
  const endereco = cliente?.endereco;

  return (
    <section className="min-w-0 space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <PageTitle>Clientes</PageTitle>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Consulte e mantenha os cadastros da empresa.
          </p>
        </div>
        {filialId && (
          <Button onClick={(event) => {
            origemDialogo.current = event.currentTarget;
            setDialog({ tipo: "criar" });
          }}>
            <Plus aria-hidden />
            Cadastrar cliente
          </Button>
        )}
      </header>
      {!filialId && (
        <Card className="p-5 sm:p-8">
          <EmptyState
            title="Selecione uma filial para cadastrar ou editar clientes"
            description=""
          />
        </Card>
      )}
      <Card className="min-w-0 overflow-hidden">
        <form
          className="grid min-w-0 gap-4 border-b border-line p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto_auto]"
          onSubmit={pesquisar}
        >
          <div className="min-w-0 space-y-2">
            <Label className="block" htmlFor="clientes-busca">Nome ou razão social</Label>
            <Input
              ref={campoBusca}
              id="clientes-busca"
              type="search"
              value={busca}
              onChange={(event) => {
                setBusca(event.target.value);
                setErroBusca(false);
              }}
              aria-invalid={erroBusca}
              aria-describedby={erroBusca ? "clientes-busca-erro" : undefined}
              maxLength={120}
              placeholder="Buscar por nome"
            />
            {erroBusca && (
              <p id="clientes-busca-erro" role="alert" className="mt-1 text-sm text-danger">
                Use o nome ou a razão social neste campo.
              </p>
            )}
          </div>
          <div className="min-w-0 space-y-2">
            <Label className="block" htmlFor="clientes-documento">CPF ou CNPJ</Label>
            <Input
              id="clientes-documento"
              value={documento}
              onChange={(event) => {
                setDocumento(event.target.value);
                setErroDocumento(false);
              }}
              maxLength={32}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-invalid={erroDocumento}
              aria-describedby={erroDocumento ? "clientes-documento-erro" : undefined}
            />
            {erroDocumento && (
              <p id="clientes-documento-erro" role="alert" className="mt-1 text-sm text-danger">
                Informe um CPF ou CNPJ válido.
              </p>
            )}
          </div>
          <Button className="lg:self-start lg:mt-7" type="submit">Buscar</Button>
          <Button className="lg:self-start lg:mt-7" type="button" variant="ghost" onClick={limparFiltros}>
            Limpar filtros
          </Button>
        </form>
        {lista.status === "carregando" && <LoadingState message="Consultando clientes…" />}
        {lista.status === "erro" && (
          <ErrorState
            title="Consulta indisponível"
            description={lista.mensagem}
            onRetry={recarregar}
          />
        )}
        {pagina?.itens.length === 0 && (
          <EmptyState
            title="Nenhum cliente encontrado"
            description="Confira os filtros ou cadastre um cliente na filial ativa."
          />
        )}
        {!!pagina?.itens.length && (
          <Table>
            <TableCaption className="sr-only">Clientes cadastrados</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Nome ou razão social</TableHead>
                <TableHead>CPF ou CNPJ</TableHead>
                <TableHead>Bairro</TableHead>
                <TableHead className="text-right" mobileRole="actions">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagina.itens.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>{item.nome ?? "Nome não informado"}</TableCell>
                  <TableCell>{documentoFormatado(item)}</TableCell>
                  <TableCell>{item.bairro ?? "Não informado"}</TableCell>
                  <TableCell>
                    <AcoesCliente
                      cliente={item}
                      filialId={filialId}
                      vendasHabilitadas={vendasHabilitadas}
                      abrirCadastro={mostrarCadastro}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {pagina && (pagina.pagina > 1 || pagina.total > pagina.limite) && (
          <nav
            aria-label="Paginação de clientes"
            className="flex flex-wrap items-center justify-between gap-2 border-t border-line p-4"
          >
            <p className="text-sm text-muted">
              {pagina.total} clientes · Página {pagina.pagina}
            </p>
            <div className="flex min-w-0 gap-2">
              <Button
                variant="secondary"
                disabled={pagina.pagina === 1}
                onClick={() => atualizar({ ...consulta, pagina: pagina.pagina - 1 })}
              >
                Anterior
              </Button>
              <Button
                variant="secondary"
                disabled={pagina.pagina * pagina.limite >= pagina.total}
                onClick={() => atualizar({ ...consulta, pagina: pagina.pagina + 1 })}
              >
                Próxima
              </Button>
            </div>
          </nav>
        )}
      </Card>
      <Dialog
        open={!!dialog}
        onOpenChange={(open) => {
          if (!open) fechar();
        }}
      >
        <DialogContent
          className="sm:max-w-2xl"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const origem = origemDialogo.current;
            (origem?.isConnected ? origem : campoBusca.current)?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {dialog?.tipo === "criar"
                ? "Cadastrar cliente"
                : dialog?.tipo === "editar"
                  ? "Editar cliente"
                  : "Cadastro de cliente"}
            </DialogTitle>
            <DialogDescription>Identificação, contato e endereço do cliente.</DialogDescription>
          </DialogHeader>
          {dialog?.tipo === "carregando" && (
            <DialogBody>
              <LoadingState message="Consultando cadastro…" />
            </DialogBody>
          )}
          {dialog?.tipo === "erro" && (
            <>
              <DialogBody>
                <p role="status">{dialog.mensagem}</p>
              </DialogBody>
              <DialogFooter>
                <Button variant="secondary" onClick={fechar}>
                  Fechar
                </Button>
              </DialogFooter>
            </>
          )}
          {dialog?.tipo === "detalhe" && cliente && (
            <>
              <DialogBody>
                <dl className="grid grid-cols-2 gap-4 break-words text-sm">
                  <div>
                    <dt className="text-muted">Nome ou razão social</dt>
                    <dd>{cliente.nome ?? "Não informado"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">CPF ou CNPJ</dt>
                    <dd>{documentoFormatado(cliente)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Telefone</dt>
                    <dd>{cliente.telefone ?? "Não informado"}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-muted">Endereço</dt>
                    <dd>
                      {endereco ? (
                        <>
                          <span>{endereco.logradouro}</span>
                          <span>, {endereco.numero ?? "Sem número"}</span>
                          {endereco.complemento && <span>, {endereco.complemento}</span>}
                          <br />
                          {endereco.bairro} · {endereco.cidade}/{endereco.uf} · CEP {endereco.cep}
                        </>
                      ) : (
                        "Não informado"
                      )}
                    </dd>
                  </div>
                </dl>
              </DialogBody>
              <DialogFooter>
                <Button variant="secondary" onClick={fechar}>
                  Fechar
                </Button>
                {filialId && (
                  <Button onClick={() => setDialog({ tipo: "editar", cliente })}>Editar</Button>
                )}
              </DialogFooter>
            </>
          )}
          {(dialog?.tipo === "criar" || dialog?.tipo === "editar") && (
            <ClienteForm
              cliente={cliente}
              fechar={fechar}
              onOcupado={(valor) => {
                salvando.current = valor;
              }}
              revisar={(id) => consultarCliente(ctx, id)}
              salvar={async (dados, documento, versao) => {
                const salvo =
                  cliente && versao !== undefined
                    ? await editarCliente(ctx, cliente.id, { ...dados, versaoEsperada: versao })
                    : await cadastrarCliente(ctx, {
                        nome: null,
                        telefone: null,
                        endereco: null,
                        ...dados,
                        documento,
                      });
                setDialog(cliente ? undefined : { tipo: "detalhe", cliente: salvo });
                recarregar();
                toast({
                  type: "success",
                  title: cliente ? "Cliente atualizado" : "Cliente cadastrado",
                });
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
