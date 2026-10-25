"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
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
import type { Local, ProdutoLocal, SaldoLocal } from "../../locais/model/local";
import { locaisRequest } from "../../locais/services/locais-http";
import {
  classificacoes,
  type Movimento,
  type Pagina,
  type Saldo,
} from "../model/estoque";
import { estoqueRequest } from "../services/estoque-http";
import { MovimentoForm, selectClass } from "./movimento-form";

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
function Paginacao({
  pagina,
  total,
  disabled,
  onChange,
}: {
  pagina: number;
  total: number;
  disabled: boolean;
  onChange: (pagina: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        variant="secondary"
        disabled={disabled || pagina <= 1}
        onClick={() => onChange(pagina - 1)}
      >
        Anterior
      </Button>
      <span>
        Página {pagina} · {total} registros
      </span>
      <Button
        variant="secondary"
        disabled={disabled || pagina * 20 >= total}
        onClick={() => onChange(pagina + 1)}
      >
        Próxima
      </Button>
    </div>
  );
}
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
  const filialId = filialVinculada ?? inicial.filialId ?? "";
  const [filtros, setFiltros] = useState({
    produtoId: inicial.produtoId ?? "",
    localId: inicial.localId ?? "",
    classificacao: inicial.classificacao ?? "",
    tipo: inicial.tipo ?? "",
    buscaProduto: inicial.buscaProduto ?? "",
    buscaLocal: inicial.buscaLocal ?? "",
  });
  const [rascunho, setRascunho] = useState(filtros);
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
  useEffect(() => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({
      ...filtros,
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
    filtros,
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
        if (filtros[key]) query[key] = filtros[key];
      const localQuery = {
        ...(filtros.produtoId ? { produtoId: filtros.produtoId } : {}),
        ...(filtros.localId ? { localId: filtros.localId } : {}),
        pagina: String(localPagina),
      };
      Promise.all([
        estoqueRequest<Pagina<Saldo>>(filialId, "saldos", {
          ...query,
          pagina: String(pagina),
        }),
        estoqueRequest<Pagina<Movimento>>(filialId, "movimentos", {
          ...query,
          ...(filtros.tipo ? { tipo: filtros.tipo } : {}),
          pagina: String(historicoPagina),
        }),
        filtros.classificacao === "PROPRIO_TERCEIRO"
          ? Promise.resolve(vazio<SaldoLocal>())
          : locaisRequest<Pagina<SaldoLocal>>(filialId, "saldos", localQuery),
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
  }, [filialId, filtros, pagina, historicoPagina, localPagina, versao]);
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
    setPagina(1);
    setHistoricoPagina(1);
    setLocalPagina(1);
  }
  return (
    <main className="space-y-6" aria-busy={loading}>
      <header>
        <h1 className="text-2xl font-semibold">Estoque e movimentações</h1>
        <p>Consulte saldos, locais e histórico da filial autorizada.</p>
      </header>
      {!filialId ? (
        <p>Selecione uma filial na navegação para consultar o estoque.</p>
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
          <form
            aria-label="Filtrar estoque"
            onSubmit={buscar}
            className="grid gap-4 rounded-card border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            <label>
              Pesquisar produto
              <Input
                value={rascunho.buscaProduto}
                onChange={(e) =>
                  setRascunho({ ...rascunho, buscaProduto: e.target.value })
                }
              />
            </label>
            <label>
              Pesquisar local
              <Input
                value={rascunho.buscaLocal}
                onChange={(e) =>
                  setRascunho({ ...rascunho, buscaLocal: e.target.value })
                }
              />
            </label>
            <label>
              Filtrar produto
              <select
                className={selectClass}
                value={rascunho.produtoId}
                onChange={(e) =>
                  setRascunho({ ...rascunho, produtoId: e.target.value })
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
              Filtrar local
              <select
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
            <label>
              Filtrar classificação
              <select
                className={selectClass}
                value={rascunho.classificacao}
                onChange={(e) =>
                  setRascunho({ ...rascunho, classificacao: e.target.value })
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
            <label>
              Filtrar tipo no histórico
              <select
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
            <p className="text-sm sm:col-span-2">
              Opções limitadas a 100 resultados. Use a pesquisa para refinar;
              seleções preenchidas são preservadas.
            </p>
            <div className="flex gap-2">
              <Button type="submit" disabled={loading}>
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
                  setPagina(1);
                  setHistoricoPagina(1);
                  setLocalPagina(1);
                }}
              >
                Limpar busca
              </Button>
            </div>
          </form>
          {loading && <p role="status">Carregando estoque e histórico…</p>}
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">
              {filtros.localId
                ? "Saldos no local selecionado"
                : "Saldos da filial por classificação"}
            </h2>
            {!loading && !erro && !saldos.total && (
              <p>Nenhum saldo encontrado.</p>
            )}
            <Table>
              <TableCaption className="sr-only">Saldos de estoque</TableCaption>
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
                    <TableCell>{s.produto.nome}</TableCell>
                    <TableCell>{classificacoes[s.classificacao]}</TableCell>
                    <TableCell>
                      {s.local ??
                        (s.classificacao === "PROPRIO_TERCEIRO"
                          ? "Sem local interno"
                          : "Total dos locais")}
                    </TableCell>
                    <TableCell>{s.disponivel}</TableCell>
                    <TableCell>{s.reservado}</TableCell>
                    <TableCell>{s.emTransito}</TableCell>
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
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">
              Distribuição do estoque próprio na loja
            </h2>
            {!loading && !erro && !saldosLocais.total && (
              <p>Nenhum saldo por local para estes filtros.</p>
            )}
            <Table>
              <TableCaption className="sr-only">
                Distribuição por local
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Produto</TableHead>
                  <TableHead>Local físico</TableHead>
                  <TableHead>Quantidade</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {saldosLocais.itens.map((s) => (
                  <TableRow key={`${s.produtoId}-${s.localId}`}>
                    <TableCell>{s.produto}</TableCell>
                    <TableCell>{s.local}</TableCell>
                    <TableCell>{s.quantidade}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Paginacao
              pagina={localPagina}
              total={saldosLocais.total}
              disabled={loading}
              onChange={setLocalPagina}
            />
          </section>
          <MovimentoForm
            empresaId={empresaId}
            filialId={filialId}
            produtos={produtos}
            locais={locais}
            onSaved={() => setVersao((v) => v + 1)}
          />
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">
              Histórico de movimentações
            </h2>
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
                    "Classificação",
                    "Local físico",
                    "Quantidade",
                    "Saldo anterior / posterior",
                    "Origem / destino",
                    "Justificativa / observação",
                    "Responsável",
                    "Unidades",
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
                    <TableCell>{m.produto?.nome ?? m.produtoId}</TableCell>
                    <TableCell>
                      {m.tipo} · {m.sentido}
                    </TableCell>
                    <TableCell>{classificacoes[m.classificacao]}</TableCell>
                    <TableCell>
                      {m.local ??
                        (m.classificacao === "PROPRIO_TERCEIRO"
                          ? "Sem local interno"
                          : "Local não registrado")}
                    </TableCell>
                    <TableCell>{m.quantidade}</TableCell>
                    <TableCell>
                      {m.disponivelAnterior} / {m.disponivelPosterior}
                    </TableCell>
                    <TableCell>
                      {m.origem ?? "—"} / {m.destino ?? "—"}
                    </TableCell>
                    <TableCell>
                      {m.justificativa ?? "—"} / {m.observacao ?? "—"}
                    </TableCell>
                    <TableCell>{m.atorUsuarioId}</TableCell>
                    <TableCell>{m.unidadesIds?.join(", ") || "—"}</TableCell>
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
        </>
      )}
    </main>
  );
}
