"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  StockPagination as Paginacao,
  StockProduct,
} from "@/features/empresa/estoque/components/stock-ui";
import {
  Layers,
  MapPin,
  ArrowRightLeft,
  History,
  Plus,
  Search,
  Package,
  Building2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { SectionTabs } from "@/components/ui/section-tabs";
import { RecordDetails } from "@/components/ui/record-details";
import { DistributionTable } from "@/features/empresa/locais/components/distribution-table";
import styles from "./stock-workspace.module.css";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  Local,
  ProdutoLocal,
  SaldoLocal,
} from "@/features/empresa/locais/model/local";
import { locaisRequest } from "@/features/empresa/locais/services/locais-http";
import {
  classificacoes,
  type Movimento,
  type Pagina,
  type Saldo,
} from "../model/estoque";
import { estoqueRequest } from "../services/estoque-http";
import { MovimentoForm, selectClass } from "./movimento-form";

const abas = [
  {
    id: "saldos",
    icon: <Layers size={16} aria-hidden="true" />,
    label: "Saldos",
  },
  {
    id: "distribuicao",
    icon: <MapPin size={16} aria-hidden="true" />,
    label: "Distribuição por local",
  },
  {
    id: "registro",
    icon: <ArrowRightLeft size={16} aria-hidden="true" />,
    label: "Registrar movimentação",
  },
  {
    id: "historico",
    icon: <History size={16} aria-hidden="true" />,
    label: "Histórico",
  },
];
const vazio = <T,>(): Pagina<T> => ({
  itens: [],
  total: 0,
  pagina: 1,
  limite: 20,
});
const paginaValida = (value?: string) =>
  value && /^[1-9]\d*$/.test(value) && Number(value) <= 100000
    ? Number(value)
    : 1;
export function EstoqueScreen({
  empresaId,
  administrador,
  filialVinculada,
  inicial = {},
}: {
  empresaId: string;
  administrador: boolean;
  filialVinculada: string | null;
  inicial?: Record<string, string>;
}) {
  const router = useRouter();
  const [aba, setAba] = useState(
    abas.some((a) => a.id === inicial.aba) ? inicial.aba : "saldos",
  );
  const [detalhe, setDetalhe] = useState<Movimento | null>(null);
  const filialId = filialVinculada ?? inicial.filialId ?? "";
  const inicialSaldos = {
    produtoId: inicial.produtoId ?? "",
    localId: inicial.localId ?? "",
    classificacao: inicial.classificacao ?? "",
    tipo: inicial.tipo ?? "",
    buscaProduto: inicial.buscaProduto ?? "",
    buscaLocal: inicial.buscaLocal ?? "",
  };
  const legado = inicial.filtrosSeparados !== "1";
  const [consultas, setConsultas] = useState({
    saldos: inicialSaldos,
    distribuicao: {
      ...inicialSaldos,
      produtoId:
        inicial.distribuicaoProduto ??
        (legado ? (inicial.produtoId ?? "") : ""),
      localId:
        inicial.distribuicaoLocal ?? (legado ? (inicial.localId ?? "") : ""),
      classificacao: "",
      tipo: "",
      buscaProduto: inicial.distribuicaoBuscaProduto ?? "",
      buscaLocal: inicial.distribuicaoBuscaLocal ?? "",
    },
    historico: {
      ...inicialSaldos,
      produtoId:
        inicial.historicoProduto ?? (legado ? (inicial.produtoId ?? "") : ""),
      localId:
        inicial.historicoLocal ?? (legado ? (inicial.localId ?? "") : ""),
      classificacao:
        inicial.historicoClassificacao ??
        (legado ? (inicial.classificacao ?? "") : ""),
      tipo: inicial.historicoTipo ?? (legado ? (inicial.tipo ?? "") : ""),
      buscaProduto: inicial.historicoBuscaProduto ?? "",
      buscaLocal: inicial.historicoBuscaLocal ?? "",
    },
    registro: {
      ...inicialSaldos,
      produtoId: "",
      localId: "",
      classificacao: "",
      tipo: "",
    },
  });
  const [rascunhos, setRascunhos] = useState(consultas);
  const chave = aba as keyof typeof consultas;
  const filtros = consultas[chave];
  const rascunho = rascunhos[chave];
  function setFiltros(valor: typeof inicialSaldos) {
    setConsultas((antes) => ({ ...antes, [chave]: valor }));
  }
  function setRascunho(valor: typeof inicialSaldos) {
    setRascunhos((antes) => ({ ...antes, [chave]: valor }));
  }
  const [pagina, setPagina] = useState(paginaValida(inicial.pagina));
  const [historicoPagina, setHistoricoPagina] = useState(
    paginaValida(inicial.historicoPagina),
  );
  const [localPagina, setLocalPagina] = useState(
    paginaValida(inicial.localPagina),
  );
  const [saldos, setSaldos] = useState(vazio<Saldo>);
  const [historico, setHistorico] = useState(vazio<Movimento>);
  const [saldosLocais, setSaldosLocais] = useState(vazio<SaldoLocal>);
  const [produtos, setProdutos] = useState<ProdutoLocal[]>([]);
  const [locais, setLocais] = useState<Local[]>([]);
  const [rotulos, setRotulos] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(Boolean(filialId));
  const [erro, setErro] = useState("");
  const [versao, setVersao] = useState(0);
  const [indicadores, setIndicadores] = useState<{
    produtos: number;
    locais: number;
  } | null>(null);
  useEffect(() => {
    if (!filialId) return;
    let atual = true;
    Promise.all([
      locaisRequest<Pagina<ProdutoLocal>>(filialId, "produtos", {
        limite: "1",
      }),
      locaisRequest<Pagina<Local>>(filialId, "", {
        ativo: "true",
        limite: "1",
      }),
    ])
      .then(([p, l]) => {
        if (atual) setIndicadores({ produtos: p.total, locais: l.total });
      })
      .catch(() => {
        if (atual) setIndicadores(null);
      });
    return () => {
      atual = false;
    };
  }, [filialId, versao]);
  useEffect(() => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({
      ...consultas.saldos,
      filtrosSeparados: "1",
      aba,
      distribuicaoProduto: consultas.distribuicao.produtoId,
      distribuicaoLocal: consultas.distribuicao.localId,
      distribuicaoBuscaProduto: consultas.distribuicao.buscaProduto,
      distribuicaoBuscaLocal: consultas.distribuicao.buscaLocal,
      historicoProduto: consultas.historico.produtoId,
      historicoLocal: consultas.historico.localId,
      historicoClassificacao: consultas.historico.classificacao,
      historicoTipo: consultas.historico.tipo,
      historicoBuscaProduto: consultas.historico.buscaProduto,
      historicoBuscaLocal: consultas.historico.buscaLocal,
      filialId: administrador ? filialId : "",
      pagina: String(pagina),
      historicoPagina: String(historicoPagina),
      localPagina: String(localPagina),
    }))
      if (value) params.set(key, value);
    router.replace(`/app/estoque?${params}`, { scroll: false });
  }, [
    administrador,
    filialId,
    consultas,
    aba,
    pagina,
    historicoPagina,
    localPagina,
    router,
  ]);
  useEffect(() => {
    if (!filialId) return;
    let atual = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setErro("");
      const query: Record<string, string> = {};
      for (const key of ["produtoId", "localId", "classificacao"] as const)
        if (consultas.saldos[key]) query[key] = consultas.saldos[key];
      const localQuery = {
        ...(consultas.distribuicao.produtoId
          ? { produtoId: consultas.distribuicao.produtoId }
          : {}),
        ...(consultas.distribuicao.localId
          ? { localId: consultas.distribuicao.localId }
          : {}),
        pagina: String(localPagina),
      };
      Promise.all([
        estoqueRequest<Pagina<Saldo>>(filialId, "saldos", {
          ...query,
          pagina: String(pagina),
        }),
        estoqueRequest<Pagina<Movimento>>(filialId, "movimentos", {
          ...Object.fromEntries(
            Object.entries(consultas.historico).filter(
              ([key, value]) =>
                ["produtoId", "localId", "classificacao", "tipo"].includes(
                  key,
                ) && value,
            ),
          ),
          pagina: String(historicoPagina),
        }),
        locaisRequest<Pagina<SaldoLocal>>(filialId, "saldos", localQuery),
      ])
        .then(([s, h, l]) => {
          if (atual) {
            setSaldos(s);
            setHistorico(h);
            setSaldosLocais(l);
          }
        })
        .catch((error) => {
          if (atual) {
            setErro(
              error instanceof Error
                ? error.message
                : "Não foi possível consultar o estoque.",
            );
            setSaldos(vazio());
            setHistorico(vazio());
            setSaldosLocais(vazio());
          }
        })
        .finally(() => {
          if (atual) setLoading(false);
        });
    }, 0);
    return () => {
      atual = false;
      clearTimeout(timer);
    };
  }, [filialId, consultas, pagina, historicoPagina, localPagina, versao]);
  useEffect(() => {
    if (!filialId) return;
    let atual = true;
    locaisRequest<Pagina<ProdutoLocal>>(filialId, "produtos", {
      limite: "100",
      ...(filtros.buscaProduto ? { busca: filtros.buscaProduto } : {}),
    })
      .then((p) => {
        if (atual) {
          setProdutos(p.itens);
          setRotulos((antes) => ({
            ...antes,
            ...Object.fromEntries(p.itens.map((p) => [p.id, p.nome])),
          }));
        }
      })
      .catch(() => {
        if (atual) setErro("Não foi possível consultar as opções de produtos.");
      });
    locaisRequest<Pagina<Local>>(filialId, "", {
      limite: "100",
      ...(filtros.buscaLocal ? { busca: filtros.buscaLocal } : {}),
    })
      .then((l) => {
        if (atual) {
          setLocais(l.itens);
          setRotulos((antes) => ({
            ...antes,
            ...Object.fromEntries(
              l.itens.map((l) => [l.id, `${l.codigo} · ${l.descricao}`]),
            ),
          }));
        }
      })
      .catch(() => {
        if (atual) setErro("Não foi possível consultar as opções de locais.");
      });
    return () => {
      atual = false;
    };
  }, [filialId, filtros.buscaProduto, filtros.buscaLocal, versao]);
  function buscar(event: FormEvent) {
    event.preventDefault();
    setFiltros({
      ...rascunho,
      buscaProduto: rascunho.buscaProduto.trim(),
      buscaLocal: rascunho.buscaLocal.trim(),
    });
    if (aba === "saldos") setPagina(1);
    if (aba === "historico") setHistoricoPagina(1);
    if (aba === "distribuicao") setLocalPagina(1);
  }
  const filtrosConsulta = (
    <details
      open={aba !== "registro" ? true : undefined}
      className={styles.lookup}
    >
      <summary hidden={aba !== "registro"}>
        Refinar seleção de produtos e locais
      </summary>
      <form
        aria-label="Filtrar estoque"
        onSubmit={buscar}
        className={styles.filters}
      >
        {aba !== "registro" && (
          <>
            <label>
              Produto
              <select
                aria-label="Filtrar produto"
                className={selectClass}
                value={rascunho.produtoId}
                onChange={(e) =>
                  setRascunho({
                    ...rascunho,
                    produtoId: e.target.value,
                  })
                }
              >
                <option value="">Todos os produtos</option>
                {rascunho.produtoId &&
                  !produtos.some((p) => p.id === rascunho.produtoId) && (
                    <option value={rascunho.produtoId}>
                      {rotulos[rascunho.produtoId] ?? rascunho.produtoId}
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
                value={rascunho.localId}
                onChange={(e) =>
                  setRascunho({ ...rascunho, localId: e.target.value })
                }
              >
                <option value="">Todos os locais</option>
                {rascunho.localId &&
                  !locais.some((l) => l.id === rascunho.localId) && (
                    <option value={rascunho.localId}>
                      {rotulos[rascunho.localId] ?? rascunho.localId}
                    </option>
                  )}
                {locais.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.codigo} · {l.descricao}
                    {l.ativo ? "" : " · Inativo"}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {aba !== "distribuicao" && aba !== "registro" && (
          <label>
            Classificação
            <select
              aria-label="Filtrar classificação"
              className={selectClass}
              value={rascunho.classificacao}
              onChange={(e) =>
                setRascunho({
                  ...rascunho,
                  classificacao: e.target.value,
                })
              }
            >
              <option value="">Todas as classificações</option>
              {Object.entries(classificacoes).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {aba === "historico" && (
          <label>
            Operação
            <select
              aria-label="Filtrar tipo no histórico"
              className={selectClass}
              value={rascunho.tipo}
              onChange={(e) =>
                setRascunho({ ...rascunho, tipo: e.target.value })
              }
            >
              <option value="">Todos os tipos</option>
              <option value="ENTRADA">Entrada</option>
              <option value="SAIDA">Saída</option>
              <option value="AJUSTE">Ajuste</option>
            </select>
          </label>
        )}
        <div className="flex gap-2">
          <Button type="submit" variant="secondary" disabled={loading}>
            <Search size={16} aria-hidden="true" />
            Buscar
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={loading}
            onClick={() => {
              const limpo = {
                produtoId: "",
                localId: "",
                classificacao: "",
                tipo: "",
                buscaProduto: "",
                buscaLocal: "",
              };
              setRascunho(limpo);
              setFiltros(limpo);
              if (aba === "saldos") setPagina(1);
              if (aba === "historico") setHistoricoPagina(1);
              if (aba === "distribuicao") setLocalPagina(1);
            }}
          >
            Limpar busca
          </Button>
        </div>
        <details
          className={styles.full}
          open={aba === "registro" ? true : undefined}
        >
          <summary
            hidden={aba === "registro"}
            className="cursor-pointer text-xs text-muted"
          >
            Pesquisar opções por nome de produto ou local
          </summary>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {" "}
            <label>
              Pesquisar produto
              <Input
                value={rascunho.buscaProduto}
                onChange={(e) =>
                  setRascunho({
                    ...rascunho,
                    buscaProduto: e.target.value,
                  })
                }
              />
            </label>
            <label>
              Pesquisar local
              <Input
                value={rascunho.buscaLocal}
                onChange={(e) =>
                  setRascunho({
                    ...rascunho,
                    buscaLocal: e.target.value,
                  })
                }
              />
            </label>
          </div>{" "}
          <p className="text-sm sm:col-span-2">
            Opções limitadas a 100 resultados. Use a pesquisa para refinar;
            seleções preenchidas são preservadas.
          </p>
        </details>
      </form>
    </details>
  );
  return (
    <div className={`${styles.workspace} space-y-6`} aria-busy={loading}>
      <p className="text-xs text-muted">Estoque / Movimentações</p>
      <header className="flex flex-wrap items-center justify-between gap-5">
        <div>
          <h1 className="text-2xl font-semibold">Estoque e movimentações</h1>
          <p className="mt-2 text-sm">
            Consulte saldos e registre entradas, saídas e ajustes.
          </p>
        </div>
        {filialId && aba !== "registro" && (
          <Button onClick={() => setAba("registro")}>
            <Plus size={18} aria-hidden="true" />
            Nova movimentação
          </Button>
        )}
      </header>
      {filialId && (
        <SectionTabs
          id="estoque"
          tabs={abas}
          active={aba}
          onChange={setAba}
          label="Seções de estoque"
        />
      )}
      {!filialId ? (
        <Card className="p-5 sm:p-8">
          <EmptyState
            title="Selecione uma filial para consultar o estoque"
            description=""
          />
        </Card>
      ) : (
        <>
          {erro && (
            <div role="alert">
              <p>{erro}</p>
              <Button
                variant="secondary"
                onClick={() => setVersao((v) => v + 1)}
              >
                Tentar novamente
              </Button>
            </div>
          )}
          {aba === "saldos" && (
            <div className={styles.stats} aria-label="Resumo da filial">
              <div className={styles.stat}>
                <Package aria-hidden="true" />
                <div>
                  <span>Produtos na filial</span>
                  <strong>
                    {indicadores?.produtos.toLocaleString("pt-BR") ?? "—"}
                  </strong>
                </div>
              </div>
              <div className={styles.stat}>
                <Building2 aria-hidden="true" />
                <div>
                  <span>Locais ativos</span>
                  <strong>
                    {indicadores?.locais.toLocaleString("pt-BR") ?? "—"}
                  </strong>
                </div>
              </div>
              <div className={styles.stat}>
                <ArrowRightLeft aria-hidden="true" />
                <div>
                  <span>Classificações</span>
                  <strong>{Object.keys(classificacoes).length}</strong>
                </div>
              </div>
            </div>
          )}
          <div
            className={
              aba === "registro"
                ? styles.registrationWorkspace
                : styles.dataCard
            }
          >
            {aba !== "registro" && (
              <div className={styles.cardHead}>
                <div>
                  <h2>
                    {aba === "saldos"
                      ? "Saldos da filial"
                      : aba === "distribuicao"
                        ? "Produtos por local"
                        : "Histórico de movimentações"}
                  </h2>
                  <p>
                    {aba === "saldos"
                      ? "Disponibilidade por produto e classificação."
                      : aba === "distribuicao"
                        ? "Estoque próprio na loja, distribuído nos locais físicos."
                        : "Entradas, saídas e ajustes registrados na filial."}
                  </p>
                </div>
              </div>
            )}
            {aba !== "registro" && filtrosConsulta}
            {loading && (
              <LoadingState
                spinnerOnly
                message="Carregando estoque e histórico…"
              />
            )}
            <section
              role="tabpanel"
              tabIndex={0}
              id="estoque-saldos-panel"
              aria-labelledby="estoque-saldos-tab"
              hidden={aba !== "saldos"}
              className={styles.dataPanel}
            >
              {!loading && !erro && !saldos.total && (
                <p>Nenhum saldo encontrado.</p>
              )}
              <Table>
                <TableCaption className="sr-only">
                  Saldos de estoque
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    {[
                      "Produto",
                      "Classificação",
                      "Local",
                      "Disponível",
                      "Reservado",
                      "Em trânsito",
                    ].map((t) => (
                      <TableHead key={t}>{t}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {saldos.itens.map((s) => (
                    <TableRow key={`${s.produtoId}-${s.classificacao}`}>
                      <TableCell>
                        <StockProduct name={s.produto.nome} />
                      </TableCell>
                      <TableCell>
                        <Badge>{classificacoes[s.classificacao]}</Badge>
                      </TableCell>
                      <TableCell>
                        {s.local ??
                          (s.classificacao === "PROPRIO_TERCEIRO"
                            ? "Sem local interno"
                            : "Total dos locais")}
                      </TableCell>
                      <TableCell data-numeric className={"font-semibold"}>
                        {s.disponivel.toLocaleString("pt-BR")}
                      </TableCell>
                      <TableCell data-numeric className={"text-muted"}>
                        {s.reservado.toLocaleString("pt-BR")}
                      </TableCell>
                      <TableCell data-numeric className={"text-muted"}>
                        {s.emTransito.toLocaleString("pt-BR")}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Paginacao
                pagina={pagina}
                total={saldos.total}
                disabled={loading}
                onChange={setPagina}
              />
            </section>
            <section
              role="tabpanel"
              tabIndex={0}
              id="estoque-distribuicao-panel"
              aria-labelledby="estoque-distribuicao-tab"
              hidden={aba !== "distribuicao"}
              className={styles.dataPanel}
            >
              {!loading && !erro && !saldosLocais.total && (
                <p>Nenhum saldo por local para estes filtros.</p>
              )}
              <DistributionTable
                items={saldosLocais.itens}
                canMove={(s) =>
                  !loading &&
                  produtos.find((p) => p.id === s.produtoId)
                    ?.controleEstoque === "QUANTIDADE"
                }
                moveHref={(s) =>
                  `/app/locais?${new URLSearchParams({ filtrosSeparados: "1", filialId, aba: "movimentacao", moverProdutoId: s.produtoId, origemLocalId: s.localId })}`
                }
              />
              <Paginacao
                pagina={localPagina}
                total={saldosLocais.total}
                disabled={loading}
                onChange={setLocalPagina}
              />
            </section>
            <div
              role="tabpanel"
              tabIndex={0}
              id="estoque-registro-panel"
              aria-labelledby="estoque-registro-tab"
              hidden={aba !== "registro"}
            >
              <MovimentoForm
                lookup={aba === "registro" ? filtrosConsulta : undefined}
                empresaId={empresaId}
                filialId={filialId}
                produtos={produtos}
                locais={locais}
                onSaved={() => setVersao((v) => v + 1)}
              />
            </div>
            <section
              role="tabpanel"
              tabIndex={0}
              id="estoque-historico-panel"
              aria-labelledby="estoque-historico-tab"
              hidden={aba !== "historico"}
              className={styles.dataPanel}
            >
              {!loading && !erro && !historico.total && (
                <p>Nenhum movimento encontrado.</p>
              )}
              <Table>
                <TableCaption className="sr-only">
                  Histórico de estoque
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    {[
                      "Data e hora",
                      "Produto",
                      "Operação",
                      "Local físico",
                      "Quantidade",
                      "Responsável",
                      "Ações",
                    ].map((t) => (
                      <TableHead key={t}>{t}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historico.itens.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell>
                        {new Date(m.ocorridoEm).toLocaleString("pt-BR", {
                          timeZone: "America/Sao_Paulo",
                        })}
                      </TableCell>
                      <TableCell>
                        <StockProduct name={m.produto?.nome ?? m.produtoId} />
                      </TableCell>
                      <TableCell>
                        <Badge
                          tone={
                            m.tipo === "ENTRADA"
                              ? "success"
                              : m.tipo === "AJUSTE"
                                ? "warning"
                                : "neutral"
                          }
                        >
                          {
                            {
                              ENTRADA: "Entrada",
                              SAIDA: "Saída",
                              AJUSTE: "Ajuste",
                            }[m.tipo]
                          }
                        </Badge>
                        {m.tipo === "AJUSTE" && (
                          <span className={styles.subtext}>
                            {m.sentido === "AUMENTO" ? "Aumento" : "Redução"}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        {m.local ??
                          (m.classificacao === "PROPRIO_TERCEIRO"
                            ? "Sem local interno"
                            : "Local não registrado")}
                      </TableCell>
                      <TableCell data-numeric className="font-semibold">
                        {m.sentido === "REDUCAO" || m.tipo === "SAIDA"
                          ? "−"
                          : "+"}
                        {m.quantidade?.toLocaleString("pt-BR") ?? "—"}
                      </TableCell>
                      <TableCell>{m.responsavel ?? "Responsável indisponível"}</TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDetalhe(m)}
                        >
                          Detalhes
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Paginacao
                pagina={historicoPagina}
                total={historico.total}
                disabled={loading}
                onChange={setHistoricoPagina}
              />
            </section>
          </div>
        </>
      )}
      <RecordDetails
        contentClassName={styles.dialog}
        title="Detalhes da movimentação de estoque"
        onClose={() => setDetalhe(null)}
        rows={
          detalhe
            ? [
                ["Registro", detalhe.id],
                ["Produto", detalhe.produto?.nome ?? detalhe.produtoId],
                [
                  "Data e hora",
                  new Date(detalhe.ocorridoEm).toLocaleString("pt-BR", {
                    timeZone: "America/Sao_Paulo",
                  }),
                ],
                ["Operação", `${detalhe.tipo} · ${detalhe.sentido}`],
                ["Classificação", classificacoes[detalhe.classificacao]],
                [
                  "Local físico",
                  detalhe.local ??
                    (detalhe.classificacao === "PROPRIO_TERCEIRO"
                      ? "Sem local interno"
                      : "Local não registrado"),
                ],
                ["Quantidade", String(detalhe.quantidade)],
                [
                  "Saldo anterior / posterior",
                  `${detalhe.disponivelAnterior} / ${detalhe.disponivelPosterior}`,
                ],
                ["Origem da operação", detalhe.origem ?? "—"],
                ["Destino da operação", detalhe.destino ?? "—"],
                ["Justificativa", detalhe.justificativa ?? "—"],
                ["Observação", detalhe.observacao ?? "—"],
                ["Responsável", detalhe.responsavel ?? "Responsável indisponível"],
                ["Unidades", detalhe.unidadesIds?.join(", ") || "—"],
              ]
            : null
        }
      />
    </div>
  );
}
