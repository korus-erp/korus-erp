"use client";

import { useFeedbackState } from "@/components/ui/use-feedback-state";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  StockPagination as Paginacao,
  StockProduct,
} from "@/features/empresa/estoque/components/stock-ui";
import {
  Plus,
  MapPin,
  Package,
  ArrowRightLeft,
  History,
  Search,
  Pencil,
  Lock,
  Info,
  ArrowRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
} from "@/components/ui/dialog";
import type {
  Local,
  ProdutoLocal,
  MovimentoLocal,
  SaldoLocal,
  Pagina,
} from "../model/local";
import { locaisRequest } from "../services/locais-http";

import { SectionTabs } from "@/components/ui/section-tabs";
import { AvailabilitySummary } from "@/features/empresa/estoque/components/availability-summary";
import { DistributionTable } from "./distribution-table";
import { RecordDetails } from "@/components/ui/record-details";
import styles from "@/features/empresa/estoque/components/stock-workspace.module.css";
const abas = [
  {
    id: "cadastro",
    icon: <MapPin size={16} aria-hidden="true" />,
    label: "Cadastro",
  },
  {
    id: "saldos",
    icon: <Package size={16} aria-hidden="true" />,
    label: "Produtos e Saldos",
  },
  {
    id: "movimentacao",
    icon: <ArrowRightLeft size={16} aria-hidden="true" />,
    label: "Movimentação entre Locais",
  },
  {
    id: "historico",
    icon: <History size={16} aria-hidden="true" />,
    label: "Histórico",
  },
];
const selectClass =
  "min-h-10 w-full cursor-pointer rounded-control border border-line bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed";
const empty = <T,>(): Pagina<T> => ({
  itens: [],
  total: 0,
  pagina: 1,
  limite: 20,
});
export function LocaisScreen({
  administrador,
  filialVinculada,
  inicial = {},
}: {
  administrador: boolean;
  filialVinculada: string | null;
  inicial?: Record<string, string>;
}) {
  const router = useRouter();
  const [aba, setAba] = useState(
    abas.some((a) => a.id === inicial.aba) ? inicial.aba : "cadastro",
  );
  const [editorAberto, setEditorAberto] = useState(false);
  const [revisao, setRevisao] = useState(false);
  const [detalhe, setDetalhe] = useState<MovimentoLocal | null>(null);
  const [distribuicao, setDistribuicao] = useState<SaldoLocal[] | null>(null);
  const [erroSaldo, setErroSaldo] = useState("");
  const [pesquisaMovimento, setPesquisaMovimento] = useState({
    buscaProduto: "",
    buscaLocal: "",
  });
  const [opcoesMovimento, setOpcoesMovimento] = useState(pesquisaMovimento);
  const [pesquisaHistorico, setPesquisaHistorico] = useState({
    buscaProduto: inicial.historicoBuscaProduto ?? "",
    buscaLocal: inicial.historicoBuscaLocal ?? "",
  });
  const [opcoesHistorico, setOpcoesHistorico] = useState(pesquisaHistorico);
  const legado = inicial.filtrosSeparados !== "1";
  const [historicoLocal, setHistoricoLocal] = useState(
    inicial.historicoLocal ?? (legado ? (inicial.localId ?? "") : ""),
  );
  const [historicoProduto, setHistoricoProduto] = useState(
    inicial.historicoProduto ?? (legado ? (inicial.produtoId ?? "") : ""),
  );
  const [historicoFiltros, setHistoricoFiltros] = useState({
    localId: historicoLocal,
    produtoId: historicoProduto,
  });
  const filial = filialVinculada ?? inicial.filialId ?? "";
  const [busca, setBusca] = useState(inicial.busca ?? "");
  const [ativo, setAtivo] = useState(inicial.ativo ?? "");
  const [pagina, setPagina] = useState(Number(inicial.pagina) || 1);
  const [saldoPagina, setSaldoPagina] = useState(
    Number(inicial.saldoPagina) || 1,
  );
  const [historicoPagina, setHistoricoPagina] = useState(
    Number(inicial.historicoPagina) || 1,
  );
  const [localFiltro, setLocalFiltro] = useState(inicial.localId ?? "");
  const [produtoFiltro, setProdutoFiltro] = useState(inicial.produtoId ?? "");
  const [locais, setLocais] = useState(empty<Local>);
  const [opcoes, setOpcoes] = useState<Local[]>([]);
  const [rotulosLocais, setRotulosLocais] = useState<Record<string, string>>(
    {},
  );
  const [produtos, setProdutos] = useState<ProdutoLocal[]>([]);
  const [rotulosProdutos, setRotulosProdutos] = useState<
    Record<string, string>
  >({});
  const [buscaProduto, setBuscaProduto] = useState(inicial.buscaProduto ?? "");
  const [buscaLocal, setBuscaLocal] = useState(inicial.buscaLocal ?? "");
  const [filtrosLocais, setFiltrosLocais] = useState({ busca, ativo });
  const [filtrosSaldos, setFiltrosSaldos] = useState({
    produtoId: produtoFiltro,
    localId: localFiltro,
    buscaProduto,
    buscaLocal,
  });
  const [saldos, setSaldos] = useState(empty<SaldoLocal>);
  const [historico, setHistorico] = useState(empty<MovimentoLocal>);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useFeedbackState<string>("", "error");
  const [sucesso, setSucesso] = useFeedbackState<string>("", "success");
  const [versao, setVersao] = useState(0);
  const [edicao, setEdicao] = useState<Local | null>(null);
  const [codigo, setCodigo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [confirmacao, setConfirmacao] = useState<Local | null>(null);
  const [produto, setProduto] = useState(inicial.moverProdutoId ?? "");
  const [origem, setOrigem] = useState(inicial.origemLocalId ?? "");
  const [destino, setDestino] = useState("");
  const [quantidade, setQuantidade] = useState("1");
  const [observacao, setObservacao] = useState("");
  const [original, setOriginal] = useState("");
  const [justificativa, setJustificativa] = useState("");
  const envio = useRef(false);
  // Uma tentativa de resultado incerto conserva a chave; mudança de conteúdo ganha outra.
  const tentativa = useRef<{ conteudo: string; chave: string } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({
      filtrosSeparados: "1",
      filialId: administrador ? filial : "",
      aba,
      saldoPagina: String(saldoPagina),
      historicoPagina: String(historicoPagina),
      historicoBuscaProduto: opcoesHistorico.buscaProduto,
      historicoBuscaLocal: opcoesHistorico.buscaLocal,
      buscaProduto: filtrosSaldos.buscaProduto,
      buscaLocal: filtrosSaldos.buscaLocal,
      historicoLocal: historicoFiltros.localId,
      historicoProduto: historicoFiltros.produtoId,
      ...filtrosLocais,
      pagina: String(pagina),
      localId: filtrosSaldos.localId,
      produtoId: filtrosSaldos.produtoId,
    }))
      if (value) params.set(key, value);
    router.replace(`/app/locais?${params}`, { scroll: false });
  }, [
    administrador,
    filial,
    aba,
    saldoPagina,
    historicoPagina,
    historicoFiltros,
    opcoesHistorico,
    filtrosLocais,
    pagina,
    filtrosSaldos,
    router,
  ]);
  useEffect(() => {
    if (!filial) return;
    let atual = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setErro("");
      const filtro = {
        ...(filtrosSaldos.localId ? { localId: filtrosSaldos.localId } : {}),
        ...(filtrosSaldos.produtoId
          ? { produtoId: filtrosSaldos.produtoId }
          : {}),
      };
      Promise.all([
        locaisRequest<Pagina<Local>>(filial, "", {
          pagina: String(pagina),
          ...(filtrosLocais.busca ? { busca: filtrosLocais.busca } : {}),
          ...(filtrosLocais.ativo ? { ativo: filtrosLocais.ativo } : {}),
        }),
        locaisRequest<Pagina<SaldoLocal>>(filial, "saldos", {
          ...filtro,
          pagina: String(saldoPagina),
        }),
        locaisRequest<Pagina<MovimentoLocal>>(filial, "movimentos", {
          ...Object.fromEntries(
            Object.entries(historicoFiltros).filter(([, value]) => value),
          ),
          pagina: String(historicoPagina),
        }),
      ])
        .then(([l, s, h]) => {
          if (atual) {
            setLocais(l);
            setSaldos(s);
            setHistorico(h);
          }
        })
        .catch((error) => {
          if (atual) {
            setErro(error.message);
            setLocais(empty());
            setSaldos(empty());
            setHistorico(empty());
          }
        })
        .finally(() => {
          if (atual) setLoading(false);
        });
    }, 200);
    return () => {
      atual = false;
      clearTimeout(timer);
    };
  }, [
    setErro,
    filial,
    pagina,
    saldoPagina,
    historicoPagina,
    filtrosLocais,
    filtrosSaldos,
    historicoFiltros,
    versao,
  ]);
  const buscaOpcoes =
    aba === "movimentacao"
      ? opcoesMovimento
      : aba === "historico"
        ? opcoesHistorico
        : filtrosSaldos;
  useEffect(() => {
    if (!filial) return;
    let atual = true;
    const timer = setTimeout(() => {
      Promise.all([
        locaisRequest<Pagina<Local>>(filial, "", {
          limite: "100",
          ...(buscaOpcoes.buscaLocal ? { busca: buscaOpcoes.buscaLocal } : {}),
        }),
        locaisRequest<Pagina<ProdutoLocal>>(filial, "produtos", {
          limite: "100",
          ...(buscaOpcoes.buscaProduto
            ? { busca: buscaOpcoes.buscaProduto }
            : {}),
        }),
      ])
        .then(([l, p]) => {
          if (atual) {
            setOpcoes(l.itens);
            setProdutos(p.itens);
            setRotulosLocais((anteriores) => ({
              ...anteriores,
              ...Object.fromEntries(
                l.itens.map((local) => [
                  local.id,
                  `${local.codigo} · ${local.descricao}`,
                ]),
              ),
            }));
            setRotulosProdutos((anteriores) => ({
              ...anteriores,
              ...Object.fromEntries(
                p.itens.map((produto) => [produto.id, produto.nome]),
              ),
            }));
          }
        })
        .catch((error) => {
          if (atual) setErro(error.message);
        });
    }, 200);
    return () => {
      atual = false;
      clearTimeout(timer);
    };
  }, [filial, buscaOpcoes.buscaLocal, buscaOpcoes.buscaProduto, versao, setErro]);
  useEffect(() => {
    if (!produto || !filial) return;
    let atual = true;
    locaisRequest<Pagina<SaldoLocal>>(filial, "saldos", {
      produtoId: produto,
      limite: "100",
    })
      .then(async (primeira) => {
        const itens = [...primeira.itens];
        for (let pagina = 2; itens.length < primeira.total && atual; pagina++) {
          const proxima = await locaisRequest<Pagina<SaldoLocal>>(
            filial,
            "saldos",
            { produtoId: produto, limite: "100", pagina: String(pagina) },
          );
          if (!proxima.itens.length)
            throw new Error("Disponibilidade incompleta.");
          itens.push(...proxima.itens);
        }
        if (atual) {
          setDistribuicao(itens);
          setErroSaldo("");
        }
      })
      .catch(() => {
        if (atual) {
          setDistribuicao(null);
          setErroSaldo("Não foi possível consultar a disponibilidade atual.");
        }
      });
    return () => {
      atual = false;
    };
  }, [produto, filial, versao]);
  function buscarLocais(event: FormEvent) {
    event.preventDefault();
    setPagina(1);
    setFiltrosLocais({ busca: busca.trim(), ativo });
  }
  function buscarSaldos(event: FormEvent) {
    event.preventDefault();
    setSaldoPagina(1);
    setFiltrosSaldos({
      produtoId: produtoFiltro,
      localId: localFiltro,
      buscaProduto: buscaProduto.trim(),
      buscaLocal: buscaLocal.trim(),
    });
  }
  function limparBuscaLocais() {
    setBusca("");
    setAtivo("");
    setPagina(1);
    setFiltrosLocais({ busca: "", ativo: "" });
  }
  function limparBuscaSaldos() {
    setBuscaProduto("");
    setBuscaLocal("");
    setProdutoFiltro("");
    setLocalFiltro("");
    setSaldoPagina(1);
    setFiltrosSaldos({
      produtoId: "",
      localId: "",
      buscaProduto: "",
      buscaLocal: "",
    });
  }
  async function executar(
    operation: () => Promise<void>,
    mensagemSucesso = "Operação confirmada.",
  ) {
    if (envio.current) return;
    envio.current = true;
    setBusy(true);
    setErro("");
    setSucesso("");
    try {
      await operation();
      setSucesso(mensagemSucesso);
      setVersao((v) => v + 1);
    } catch (error) {
      setErro(
        error instanceof Error ? error.message : "Não foi possível concluir.",
      );
    } finally {
      envio.current = false;
      setBusy(false);
    }
  }
  function salvar(event: FormEvent) {
    event.preventDefault();
    void executar(async () => {
      await locaisRequest(
        filial,
        edicao?.id ?? "",
        {},
        edicao ? { descricao } : { codigo, descricao },
        edicao ? "PATCH" : "POST",
      );
      setCodigo("");
      setDescricao("");
      setEdicao(null);
      setEditorAberto(false);
    });
  }
  function mover(event: FormEvent) {
    event.preventDefault();
    if (
      produtos.find((p) => p.id === produto)?.controleEstoque === "UNIDADES"
    ) {
      setErro("Movimentação por unidades indisponível nesta tela.");
      return;
    }
    if (!distribuicao || erroSaldo) {
      setErro("Consulte a disponibilidade antes de revisar.");
      return;
    }
    if (
      origem === destino ||
      !Number.isInteger(Number(quantidade)) ||
      Number(quantidade) <= 0 ||
      Number(quantidade) >
        (distribuicao.find((s) => s.localId === origem)?.quantidade ?? 0)
    ) {
      setErro(
        "Informe locais distintos e quantidade positiva dentro do saldo disponível na origem.",
      );
      return;
    }
    setErro("");
    setRevisao(true);
  }
  function confirmarMovimento() {
    void executar(async () => {
      const body = {
        produtoId: produto,
        origemLocalId: origem,
        destinoLocalId: destino,
        quantidade: Number(quantidade),
        ...(observacao.trim() ? { observacao } : {}),
        ...(original ? { movimentoOriginalId: original, justificativa } : {}),
      };
      const conteudo = JSON.stringify({ filial, ...body });
      if (tentativa.current?.conteudo !== conteudo)
        tentativa.current = { conteudo, chave: crypto.randomUUID() };
      await locaisRequest(
        filial,
        "movimentos",
        {},
        { ...body, chaveIdempotencia: tentativa.current.chave },
      );
      setRevisao(false);
      tentativa.current = null;
      setDistribuicao(null);
      setErroSaldo("");
      setProduto("");
      setOrigem("");
      setDestino("");
      setQuantidade("");
      setPesquisaMovimento({ buscaProduto: "", buscaLocal: "" });
      setOpcoesMovimento({ buscaProduto: "", buscaLocal: "" });
      setOriginal("");
      setJustificativa("");
      setObservacao("");
    }, "Movimentação realizada com sucesso.");
  }
  function corrigir(m: MovimentoLocal) {
    setRotulosLocais((anteriores) => ({
      ...anteriores,
      [m.origemLocalId]: m.origem,
      [m.destinoLocalId]: m.destino,
    }));
    setRotulosProdutos((anteriores) => ({
      ...anteriores,
      [m.produtoId]: m.produto,
    }));
    setProduto(m.produtoId);
    setOrigem(m.destinoLocalId);
    setDestino(m.origemLocalId);
    setQuantidade(String(m.quantidade));
    setOriginal(m.id);
    setJustificativa("");
    setDistribuicao(null);
    setVersao((v) => v + 1);
    setAba("movimentacao");
    requestAnimationFrame(() =>
      document.getElementById("movimentar-locais")?.focus(),
    );
  }
  const blocked = loading || busy;
  const saldoOrigem =
    distribuicao && origem
      ? (distribuicao.find((s) => s.localId === origem)?.quantidade ?? 0)
      : null;
  const saldoDestino =
    distribuicao && destino
      ? (distribuicao.find((s) => s.localId === destino)?.quantidade ?? 0)
      : null;
  const totalFilial = distribuicao?.reduce(
    (total, item) => total + item.quantidade,
    0,
  );
  return (
    <div className={`${styles.workspace} space-y-6`} aria-busy={blocked}>
      <p className="text-xs text-muted">Estoque / Locais</p>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1>Locais de estoque</h1>
          <p className="mt-2 text-sm">
            Organize os locais e acompanhe o estoque da filial.
          </p>
        </div>
        {filial && administrador && aba === "cadastro" && (
          <Button
            disabled={busy}
            onClick={() => {
              setEdicao(null);
              setCodigo("");
              setDescricao("");
              setEditorAberto(true);
            }}
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            Novo local
          </Button>
        )}
      </header>
      {filial && (
        <SectionTabs
          id="locais"
          tabs={abas}
          active={aba}
          onChange={setAba}
          label="Seções de locais de estoque"
        />
      )}
      {erro && <p role="alert">{erro}</p>}
      {sucesso && <p role="status">{sucesso}</p>}
      {!filial ? (
        <Card className="p-5 sm:p-8">
          <EmptyState
            title="Selecione uma filial para consultar locais de estoque"
            description=""
          />
        </Card>
      ) : (
        <>
          <section
            role="tabpanel"
            tabIndex={0}
            id="locais-cadastro-panel"
            aria-labelledby="locais-cadastro-tab"
            hidden={aba !== "cadastro"}
            aria-label="Cadastro"
            className={styles.dataPanel}
          >
            <div className={styles.dataCard}>
              <div className={styles.cardHead}>
                <div>
                  <h2>
                    Locais cadastrados <Badge>{locais.total}</Badge>
                  </h2>
                  <p>Posições físicas da filial selecionada.</p>
                </div>
              </div>
              <form
                aria-label="Buscar locais cadastrados"
                className={styles.filters}
                onSubmit={buscarLocais}
              >
                <label>
                  Buscar local
                  <span className={styles.searchField}>
                    <Search aria-hidden="true" />
                    <Input
                      aria-label="Pesquisar código ou descrição"
                      placeholder="Pesquisar por código ou descrição"
                      value={busca}
                      onChange={(e) => setBusca(e.target.value)}
                    />
                  </span>
                </label>
                <label>
                  Situação
                  <select
                    className={selectClass}
                    value={ativo}
                    onChange={(e) => setAtivo(e.target.value)}
                  >
                    <option value="">Todas as situações</option>
                    <option value="true">Ativos</option>
                    <option value="false">Inativos</option>
                  </select>
                </label>
                <Button type="submit" variant="secondary" disabled={blocked}>
                  <Search size={16} aria-hidden="true" />
                  Buscar
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={blocked}
                  onClick={limparBuscaLocais}
                >
                  Limpar Busca
                </Button>
              </form>
              {loading && (
                <LoadingState
                  spinnerOnly
                  message="Carregando locais e saldos…"
                />
              )}
              {!loading && !erro && locais.total === 0 && (
                <p>Nenhum local encontrado.</p>
              )}
              <div className={styles.dataPanel}>
                <Table>
                  <TableCaption className="sr-only">
                    Locais da filial
                  </TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-40">Código</TableHead>
                      <TableHead>Descrição</TableHead>
                      <TableHead className="w-40">Situação</TableHead>
                      <TableHead className="w-52 text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {locais.itens.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell className="font-mono text-xs">
                          <span className={styles.code}>{l.codigo}</span>
                        </TableCell>
                        <TableCell className="min-w-48 whitespace-normal">
                          {l.descricao}
                          {l.protegido && (
                            <span className={styles.subtext}>
                              Local padrão do sistema
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-2">
                            <Badge
                              className={styles.status}
                              data-active={l.ativo}
                              tone={l.ativo ? "success" : "neutral"}
                            >
                              {l.ativo ? "Ativo" : "Inativo"}
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell>
                          {administrador && !l.protegido ? (
                            <div className="flex justify-end gap-2">
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Editar ${l.codigo}`}
                                disabled={blocked}
                                onClick={() => {
                                  setEdicao(l);
                                  setCodigo(l.codigo);
                                  setDescricao(l.descricao);
                                  setEditorAberto(true);
                                }}
                              >
                                <Pencil size={14} aria-hidden="true" />
                                Editar
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`${l.ativo ? "Inativar" : "Reativar"} ${l.codigo}`}
                                disabled={blocked}
                                onClick={() => setConfirmacao(l)}
                              >
                                {l.ativo ? "Inativar" : "Reativar"}
                              </Button>
                            </div>
                          ) : (
                            <span className="block text-right text-sm text-muted">
                              {l.protegido ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-subtle px-2 py-1 text-xs">
                                  <Lock size={13} aria-hidden="true" />
                                  Local protegido
                                </span>
                              ) : (
                                "Somente leitura"
                              )}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <Paginacao
                pagina={pagina}
                total={locais.total}
                onChange={setPagina}
                disabled={blocked}
              />
            </div>
            <p className={styles.note}>
              <Info aria-hidden="true" />
              Locais com saldo não podem ser inativados.
            </p>
          </section>
          <section
            role="tabpanel"
            tabIndex={0}
            id="locais-saldos-panel"
            aria-labelledby="locais-saldos-tab"
            hidden={aba !== "saldos"}
            aria-label="Produtos e Saldos"
            className={styles.dataPanel}
          >
            <div className={styles.dataCard}>
              <div className={styles.cardHead}>
                <div>
                  <h2>Produtos por local</h2>
                  <p>
                    Estoque próprio na loja, distribuído nos locais físicos.
                  </p>
                </div>
              </div>
              <form
                aria-label="Buscar produtos e saldos por local"
                className={styles.filters}
                onSubmit={buscarSaldos}
              >
                <div className="contents">
                  <label>
                    Produto
                    <select
                      aria-label="Filtrar produto"
                      className={selectClass}
                      value={produtoFiltro}
                      onChange={(e) => setProdutoFiltro(e.target.value)}
                    >
                      <option value="">Todos os produtos</option>
                      {produtoFiltro &&
                        !produtos.some((p) => p.id === produtoFiltro) && (
                          <option value={produtoFiltro}>
                            {rotulosProdutos[produtoFiltro] ?? produtoFiltro}
                          </option>
                        )}
                      {produtos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Local
                    <select
                      aria-label="Filtrar local"
                      className={selectClass}
                      value={localFiltro}
                      onChange={(e) => setLocalFiltro(e.target.value)}
                    >
                      <option value="">Todos os locais</option>
                      {localFiltro &&
                        !opcoes.some((l) => l.id === localFiltro) && (
                          <option value={localFiltro}>
                            {rotulosLocais[localFiltro] ?? localFiltro}
                          </option>
                        )}
                      {opcoes.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.codigo} · {l.descricao}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button type="submit" disabled={blocked}>
                    Buscar
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={blocked}
                    onClick={limparBuscaSaldos}
                  >
                    Limpar Busca
                  </Button>
                </div>
                <details className={styles.full}>
                  <summary className="cursor-pointer text-xs text-muted">
                    Refinar opções por nome de produto ou local
                  </summary>{" "}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label>
                      Pesquisar produto para seleção
                      <Input
                        value={buscaProduto}
                        onChange={(e) => setBuscaProduto(e.target.value)}
                      />
                    </label>
                    <label>
                      Pesquisar local para seleção
                      <Input
                        value={buscaLocal}
                        onChange={(e) => setBuscaLocal(e.target.value)}
                      />
                    </label>
                  </div>
                  <p className="text-sm">
                    Seletores exibem até 100 resultados. Refine a pesquisa se
                    necessário.
                  </p>
                </details>
              </form>
              {loading && (
                <LoadingState
                  spinnerOnly
                  message="Carregando saldos por local…"
                />
              )}
              {!loading && !erro && !saldos.total && (
                <p>Nenhum saldo registrado para os filtros.</p>
              )}
              <DistributionTable
                items={saldos.itens}
                canMove={(s) =>
                  !blocked &&
                  produtos.find((p) => p.id === s.produtoId)
                    ?.controleEstoque === "QUANTIDADE"
                }
                onMove={(s) => {
                  setRotulosProdutos((r) => ({
                    ...r,
                    [s.produtoId]: s.produto,
                  }));
                  setRotulosLocais((r) => ({ ...r, [s.localId]: s.local }));
                  setProduto(s.produtoId);
                  setOrigem(s.localId);
                  setDestino("");
                  setOriginal("");
                  setJustificativa("");
                  setDistribuicao(null);
                  setErroSaldo("");
                  setVersao((v) => v + 1);
                  setAba("movimentacao");
                }}
              />
              <Paginacao
                pagina={saldoPagina}
                total={saldos.total}
                onChange={setSaldoPagina}
                disabled={blocked}
              />
            </div>
          </section>
          <section
            role="tabpanel"
            tabIndex={0}
            id="locais-movimentacao-panel"
            aria-labelledby="locais-movimentacao-tab"
            hidden={aba !== "movimentacao"}
            aria-label="Movimentação entre Locais"
            className={styles.movementLayout}
          >
            <div className={styles.movementCard}>
              <div className={styles.cardHead}>
                <div>
                  <h2
                    id="movimentar-locais"
                    tabIndex={-1}
                    className="text-lg font-semibold"
                  >
                    {original
                      ? "Movimentação corretiva"
                      : "Movimentar entre locais"}
                  </h2>
                  <p>Origem e destino dentro da filial selecionada.</p>
                </div>
                <Badge>Entre locais</Badge>
              </div>
              <form onSubmit={mover}>
                <fieldset
                  className={styles.formGrid}
                  disabled={busy || revisao}
                >
                  <label className={styles.full}>
                    Produto
                    <select
                      required
                      className={selectClass}
                      value={produto}
                      onChange={(e) => {
                        setProduto(e.target.value);
                        setDistribuicao(null);
                        setErroSaldo("");
                      }}
                      disabled={Boolean(original)}
                    >
                      <option value="">Selecione</option>
                      {produto && !produtos.some((p) => p.id === produto) && (
                        <option value={produto}>
                          {rotulosProdutos[produto] ?? produto}
                        </option>
                      )}
                      {produtos.map((p) => (
                        <option
                          key={p.id}
                          value={p.id}
                          disabled={p.controleEstoque === "UNIDADES"}
                        >
                          {p.nome}
                          {p.controleEstoque === "UNIDADES"
                            ? " · Por unidades"
                            : ""}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Local de origem
                    <select
                      required
                      className={selectClass}
                      value={origem}
                      onChange={(e) => {
                        setOrigem(e.target.value);
                        if (e.target.value === destino) setDestino("");
                      }}
                    >
                      <option value="">Selecione explicitamente</option>
                      {origem &&
                        !opcoes.some((l) => l.id === origem && l.ativo) && (
                          <option value={origem}>
                            {rotulosLocais[origem] ?? origem}
                          </option>
                        )}
                      {opcoes
                        .filter((l) => l.ativo)
                        .map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.codigo} · {l.descricao}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Local de destino
                    <select
                      required
                      className={selectClass}
                      value={destino}
                      onChange={(e) => setDestino(e.target.value)}
                    >
                      <option value="">Selecione explicitamente</option>
                      {destino &&
                        destino !== origem &&
                        !opcoes.some((l) => l.id === destino && l.ativo) && (
                          <option value={destino}>
                            {rotulosLocais[destino] ?? destino}
                          </option>
                        )}
                      {opcoes
                        .filter((l) => l.ativo && l.id !== origem)
                        .map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.codigo} · {l.descricao}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Quantidade
                    <Input
                      type="number"
                      required
                      min={1}
                      max={2147483647}
                      step={1}
                      value={quantidade}
                      onChange={(e) => setQuantidade(e.target.value)}
                    />
                  </label>
                  <label className={styles.full}>
                    Observação (opcional)
                    <Textarea
                      placeholder="Informações adicionais sobre a movimentação"
                      maxLength={1000}
                      value={observacao}
                      onChange={(e) => setObservacao(e.target.value)}
                    />
                  </label>
                  {original && (
                    <>
                      <p>Movimento original: {original}</p>
                      <label>
                        Justificativa da correção
                        <Input
                          required
                          maxLength={500}
                          value={justificativa}
                          onChange={(e) => setJustificativa(e.target.value)}
                        />
                      </label>
                    </>
                  )}
                  <details className="space-y-3 rounded-control border border-line p-4 sm:col-span-2">
                    <summary className="cursor-pointer text-sm font-medium">
                      Refinar opções de produto e local
                    </summary>
                    <p className="text-xs">
                      Refine as opções de produto e local (até 100 resultados).
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label>
                        Pesquisar produto para movimentação
                        <Input
                          value={pesquisaMovimento.buscaProduto}
                          onChange={(e) =>
                            setPesquisaMovimento({
                              ...pesquisaMovimento,
                              buscaProduto: e.target.value,
                            })
                          }
                        />
                      </label>
                      <label>
                        Pesquisar local para movimentação
                        <Input
                          value={pesquisaMovimento.buscaLocal}
                          onChange={(e) =>
                            setPesquisaMovimento({
                              ...pesquisaMovimento,
                              buscaLocal: e.target.value,
                            })
                          }
                        />
                      </label>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        setOpcoesMovimento({
                          buscaProduto: pesquisaMovimento.buscaProduto.trim(),
                          buscaLocal: pesquisaMovimento.buscaLocal.trim(),
                        })
                      }
                    >
                      Buscar opções
                    </Button>
                  </details>
                </fieldset>
                <p className={styles.formNote}>
                  O total da filial permanece igual. Produtos por unidades estão
                  indisponíveis nesta tela.
                </p>{" "}
                <div className={styles.formFooter}>
                  <Button type="submit" loading={busy}>
                    Revisar movimentação{" "}
                    <ArrowRight size={17} aria-hidden="true" />
                  </Button>
                  {original && (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setOriginal("");
                        setJustificativa("");
                      }}
                    >
                      Cancelar correção
                    </Button>
                  )}
                </div>
              </form>
            </div>
            <AvailabilitySummary
              productName={rotulosProdutos[produto]}
              location={opcoes.find((l) => l.id === origem)?.descricao}
              loading={Boolean(produto) && !distribuicao && !erroSaldo}
              error={erroSaldo}
              before={saldoOrigem}
              after={
                saldoOrigem === null ? null : saldoOrigem - Number(quantidade)
              }
              destination={
                saldoDestino === null
                  ? null
                  : {
                      before: saldoDestino,
                      after: saldoDestino + Number(quantidade),
                    }
              }
              total={totalFilial}
              onRetry={() => {
                setDistribuicao(null);
                setErroSaldo("");
                setVersao((v) => v + 1);
              }}
            />
          </section>
          <section
            role="tabpanel"
            tabIndex={0}
            id="locais-historico-panel"
            aria-labelledby="locais-historico-tab"
            hidden={aba !== "historico"}
            aria-label="Histórico"
            className={styles.dataPanel}
          >
            <div className={styles.dataCard}>
              <div className={styles.cardHead}>
                <div>
                  <h2>Histórico entre locais</h2>
                  <p>Deslocamentos internos e suas correções.</p>
                </div>
              </div>

              <form
                aria-label="Filtrar histórico entre locais"
                className={styles.filters}
                onSubmit={(e) => {
                  e.preventDefault();
                  setHistoricoPagina(1);
                  setHistoricoFiltros({
                    produtoId: historicoProduto,
                    localId: historicoLocal,
                  });
                }}
              >
                <label>
                  Produto do histórico
                  <select
                    className={selectClass}
                    value={historicoProduto}
                    onChange={(e) => setHistoricoProduto(e.target.value)}
                  >
                    <option value="">Todos os produtos</option>
                    {historicoProduto &&
                      !produtos.some((p) => p.id === historicoProduto) && (
                        <option value={historicoProduto}>
                          {rotulosProdutos[historicoProduto] ??
                            historicoProduto}
                        </option>
                      )}
                    {produtos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nome}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Local do histórico
                  <select
                    className={selectClass}
                    value={historicoLocal}
                    onChange={(e) => setHistoricoLocal(e.target.value)}
                  >
                    <option value="">Todos os locais</option>
                    {historicoLocal &&
                      !opcoes.some((l) => l.id === historicoLocal) && (
                        <option value={historicoLocal}>
                          {rotulosLocais[historicoLocal] ?? historicoLocal}
                        </option>
                      )}
                    {opcoes.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.codigo} · {l.descricao}
                      </option>
                    ))}
                  </select>
                </label>
                <Button type="submit" disabled={blocked}>
                  Buscar
                </Button>
                <Button
                  variant="ghost"
                  disabled={blocked}
                  onClick={() => {
                    setHistoricoLocal("");
                    setHistoricoProduto("");
                    setHistoricoFiltros({ localId: "", produtoId: "" });
                    setHistoricoPagina(1);
                  }}
                >
                  Limpar
                </Button>
              </form>
              <details className={styles.lookup}>
                <summary className="cursor-pointer text-sm font-medium">
                  Pesquisar opções do histórico
                </summary>
                <form
                  className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setOpcoesHistorico({
                      buscaProduto: pesquisaHistorico.buscaProduto.trim(),
                      buscaLocal: pesquisaHistorico.buscaLocal.trim(),
                    });
                  }}
                >
                  <label>
                    Pesquisar produto do histórico
                    <Input
                      value={pesquisaHistorico.buscaProduto}
                      onChange={(e) =>
                        setPesquisaHistorico({
                          ...pesquisaHistorico,
                          buscaProduto: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label>
                    Pesquisar local do histórico
                    <Input
                      value={pesquisaHistorico.buscaLocal}
                      onChange={(e) =>
                        setPesquisaHistorico({
                          ...pesquisaHistorico,
                          buscaLocal: e.target.value,
                        })
                      }
                    />
                  </label>
                  <Button type="submit" variant="secondary">
                    Buscar opções do histórico
                  </Button>
                </form>
              </details>
              {loading && (
                <LoadingState
                  spinnerOnly
                  message="Carregando histórico entre locais…"
                />
              )}
              {!loading && !erro && !historico.total && (
                <p>Nenhuma movimentação entre locais para os filtros.</p>
              )}
              <div className="overflow-hidden rounded-control border border-line">
                <Table>
                  <TableCaption className="sr-only">
                    Movimentações entre locais
                  </TableCaption>
                  <TableHeader>
                    <TableRow>
                      {[
                        "Data e hora",
                        "Produto",
                        "Origem / destino",
                        "Quantidade",
                        "Responsável",
                        "Ações",
                      ].map((t) => (
                        <TableHead
                          key={t}
                          className={
                            t === "Quantidade" || t === "Ação"
                              ? "text-right"
                              : undefined
                          }
                        >
                          {t}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {historico.itens.map((m) => (
                      <TableRow key={m.id}>
                        <TableCell className="whitespace-nowrap">
                          {new Date(m.ocorridoEm).toLocaleString("pt-BR", {
                            timeZone: "America/Sao_Paulo",
                          })}
                        </TableCell>
                        <TableCell className="font-medium">
                          <StockProduct name={m.produto} />
                          {m.movimentoOriginalId && (
                            <span className="mt-1 block text-xs text-muted">
                              Correção
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="block">{m.origem}</span>
                          <span className="mt-1 block text-xs text-muted">
                            → {m.destino}
                          </span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {m.quantidade}
                        </TableCell>
                        <TableCell>{m.responsavel}</TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDetalhe(m)}
                          >
                            Detalhes
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={
                              blocked ||
                              produtos.find((p) => p.id === m.produtoId)
                                ?.controleEstoque === "UNIDADES"
                            }
                            onClick={() => corrigir(m)}
                          >
                            Corrigir movimentação
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <Paginacao
                pagina={historicoPagina}
                total={historico.total}
                onChange={setHistoricoPagina}
                disabled={blocked}
              />
            </div>
          </section>
        </>
      )}
      <RecordDetails
        contentClassName={styles.dialog}
        title="Detalhes da movimentação entre locais"
        onClose={() => setDetalhe(null)}
        rows={
          detalhe
            ? [
                ["Registro", detalhe.id],
                ["Produto", detalhe.produto],
                [
                  "Data e hora",
                  new Date(detalhe.ocorridoEm).toLocaleString("pt-BR", {
                    timeZone: "America/Sao_Paulo",
                  }),
                ],
                ["Origem", detalhe.origem],
                ["Destino", detalhe.destino],
                ["Quantidade", String(detalhe.quantidade)],
                ["Responsável", detalhe.responsavel],
                ["Correção de", detalhe.movimentoOriginalId ?? "—"],
                ["Justificativa", detalhe.justificativa ?? "—"],
                ["Observação", detalhe.observacao ?? "—"],
                ["Unidades", detalhe.unidadesIds?.join(", ") || "—"],
                [
                  "Saldo da origem · antes / após",
                  detalhe.origemAnterior === undefined
                    ? "—"
                    : `${detalhe.origemAnterior} / ${detalhe.origemPosterior}`,
                ],
                [
                  "Saldo do destino · antes / após",
                  detalhe.destinoAnterior === undefined
                    ? "—"
                    : `${detalhe.destinoAnterior} / ${detalhe.destinoPosterior}`,
                ],
              ]
            : null
        }
      />
      <Dialog
        open={editorAberto}
        onOpenChange={(open) => {
          if (!busy) setEditorAberto(open);
        }}
      >
        <DialogContent className={styles.dialog}>
          <DialogHeader>
            <DialogTitle>{edicao ? "Editar local" : "Novo local"}</DialogTitle>
            <DialogDescription>
              {edicao
                ? "Atualize a descrição. O código é imutável."
                : "Cadastre uma posição física na filial selecionada."}
            </DialogDescription>
          </DialogHeader>
          <form aria-label="Cadastrar ou editar local" onSubmit={salvar}>
            <DialogBody className="space-y-5">
              <label className="block">
                Código *
                <Input
                  aria-label="Código"
                  aria-describedby="local-codigo-ajuda"
                  placeholder="Ex.: PRATELEIRA_01"
                  required
                  maxLength={30}
                  pattern="[A-Za-z0-9_-]+"
                  value={codigo}
                  disabled={busy || Boolean(edicao)}
                  onChange={(e) => setCodigo(e.target.value.toUpperCase())}
                />
              </label>
              <p id="local-codigo-ajuda" className="text-xs text-muted">
                {edicao
                  ? "O código não pode ser alterado."
                  : "Letras, números, hífen e sublinhado."}
              </p>
              <label className="block">
                Descrição *
                <Input
                  aria-label="Descrição"
                  placeholder="Ex.: Prateleira de acessórios"
                  required
                  maxLength={120}
                  value={descricao}
                  disabled={busy}
                  onChange={(e) => setDescricao(e.target.value)}
                />
              </label>
              {erro && <p role="alert">{erro}</p>}
            </DialogBody>
            <DialogFooter>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setEditorAberto(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" loading={busy}>
                {edicao ? "Salvar descrição" : "Cadastrar local"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={revisao}
        onOpenChange={(open) => {
          if (!busy) setRevisao(open);
        }}
      >
        <DialogContent className={styles.dialog}>
          <DialogHeader>
            <DialogTitle>Revisar movimentação entre locais</DialogTitle>
            <DialogDescription>
              Confira a distribuição. O total da filial permanece igual.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <dl className="divide-y divide-line">
              {[
                ["Produto", rotulosProdutos[produto] ?? produto],
                ["Origem", rotulosLocais[origem] ?? origem],
                ["Destino", rotulosLocais[destino] ?? destino],
                ["Quantidade", quantidade],
                ["Observação", observacao || "—"],
                [
                  "Saldo na origem · antes → após",
                  saldoOrigem === null
                    ? "Indisponível"
                    : `${saldoOrigem} → ${saldoOrigem - Number(quantidade)}`,
                ],
                [
                  "Saldo no destino · antes → após",
                  saldoDestino === null
                    ? "Indisponível"
                    : `${saldoDestino} → ${saldoDestino + Number(quantidade)}`,
                ],
                [
                  "Total da filial · inalterado",
                  totalFilial === undefined
                    ? "Indisponível"
                    : String(totalFilial),
                ],
                ...(original
                  ? [
                      ["Movimento original", original],
                      ["Justificativa", justificativa],
                    ]
                  : []),
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 py-3">
                  <dt className="text-muted">{label}</dt>
                  <dd className="break-all text-right font-medium">{value}</dd>
                </div>
              ))}
            </dl>
            {erro && <p role="alert">{erro}</p>}
          </DialogBody>
          <DialogFooter>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setRevisao(false)}
            >
              Voltar e editar
            </Button>
            <Button loading={busy} onClick={confirmarMovimento}>
              Confirmar movimentação
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(confirmacao)}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirmacao(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirmacao?.ativo ? "Inativar" : "Reativar"} local{" "}
              {confirmacao?.codigo}
            </DialogTitle>
            <DialogDescription>
              {confirmacao?.ativo
                ? "O local deixará de aceitar operações. A inativação só será confirmada se não houver saldo."
                : "O local voltará a aceitar operações na filial."}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <p>{confirmacao?.descricao}</p>
            {erro && (
              <>
                <p role="alert">{erro}</p>
                {confirmacao?.ativo && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      if (!confirmacao) return;
                      setLocalFiltro(confirmacao.id);
                      setFiltrosSaldos({
                        produtoId: "",
                        localId: confirmacao.id,
                        buscaProduto: "",
                        buscaLocal: "",
                      });
                      setSaldoPagina(1);
                      setAba("saldos");
                      setConfirmacao(null);
                    }}
                  >
                    Ver Produtos e Saldos deste local
                  </Button>
                )}
              </>
            )}
          </DialogBody>
          <DialogFooter>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setConfirmacao(null)}
            >
              Cancelar
            </Button>
            <Button
              loading={busy}
              onClick={() => {
                if (confirmacao)
                  void executar(async () => {
                    await locaisRequest(
                      filial,
                      confirmacao.id,
                      {},
                      { ativo: !confirmacao.ativo },
                      "PATCH",
                    );
                    setConfirmacao(null);
                  });
              }}
            >
              Confirmar mudança de estado
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
