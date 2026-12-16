"use client";
import { gerarUuid } from "@/lib/uuid";
import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResponsiveRecordContent } from "@/components/ui/record-card";
import { locaisRequest } from "@/features/empresa/locais/services/locais-http";
import { listarUnidades } from "@/features/empresa/produtos/services/catalogo-actions-service";
import type { UnidadesPage } from "@/features/empresa/produtos/model/unidade-fisica";
import type { Local, ProdutoLocal, SaldoLocal, Pagina } from "@/features/empresa/locais/model/local";
import { listarPecas, mensagemOs } from "../services/os-http";
import { formatarData, type Detalhe } from "../model/os";
import type { PaginaPecas } from "../model/documentos";
import { OperationForm, selectClass, type PrepararOperacao } from "./os-operation-form";

export function OsParts({ data, filialId, tecnico, disabled, revision, preparar }: { data: Detalhe; filialId: string; tecnico: boolean; disabled: boolean; revision: number; preparar: PrepararOperacao }) {
  const errorId = useId();
  const [historico, setHistorico] = useState<PaginaPecas | null>(null);
  const [pagina, setPagina] = useState(1);
  const [historyError, setHistoryError] = useState("");
  const [retry, setRetry] = useState(0);
  const [busca, setBusca] = useState("");
  const [produtos, setProdutos] = useState<Pagina<ProdutoLocal> | null>(null);
  const [produto, setProduto] = useState<ProdutoLocal | null>(null);
  const [saldos, setSaldos] = useState<Pagina<SaldoLocal> | null>(null);
  const [locais, setLocais] = useState<Local[]>([]);
  const [saldoPagina, setSaldoPagina] = useState(1);
  const [localId, setLocalId] = useState("");
  const [quantidade, setQuantidade] = useState("1");
  const [unidades, setUnidades] = useState<UnidadesPage | null>(null);
  const [unitPage, setUnitPage] = useState(1);
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [stockLoading, setStockLoading] = useState(false);
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [unitsError, setUnitsError] = useState("");
  const podeUsar = tecnico && data.situacao === "EM_EXECUCAO" && data.propostaVigente?.situacao === "AUTORIZADA";
  const individual = produto?.controleEstoque === "UNIDADES";
  useEffect(() => {
    const controller = new AbortController();
    listarPecas(filialId, data.id, new URLSearchParams({ pagina: String(pagina), limite: "20", limiteHistorico: "20" }), fetch, controller.signal).then(value => { if (!controller.signal.aborted) { setHistorico(value); setHistoryError(""); } }, reason => { if (!controller.signal.aborted) { setHistorico(null); setHistoryError(mensagemOs(reason)); } });
    return () => controller.abort();
  }, [filialId, data, pagina, revision, retry]);
  useEffect(() => {
    if (!produto) return;
    let active = true;
    Promise.all([
      locaisRequest<Pagina<SaldoLocal>>(filialId, "saldos", { produtoId: produto.id, pagina: String(saldoPagina), limite: "100" }),
      (async () => {
        const result: Local[] = []; let page = 1;
        while (true) {
          const current = await locaisRequest<Pagina<Local>>(filialId, "", { ativo: "true", pagina: String(page), limite: "100" });
          result.push(...current.itens);
          if (result.length >= current.total) return result;
          if (!current.itens.length || page >= 10) throw new Error("Lista de locais incompleta");
          page++;
        }
      })(),
    ]).then(([values, places]) => { if (active) { setSaldos(values); setLocais(places); setStockLoading(false); } }, () => { if (active) { setSaldos(null); setLocais([]); setStockLoading(false); setError("Não foi possível consultar a disponibilidade por local. Atualize as peças."); } });
    return () => { active = false; };
  }, [filialId, data, produto, saldoPagina, revision, retry]);
  useEffect(() => {
    if (!produto || !individual || !localId) return;
    const controller = new AbortController();
    listarUnidades(data.empresaId, filialId, produto.id, unitPage, controller.signal).then(value => { if (!controller.signal.aborted) { setUnidades(value); setUnitsLoading(false); } }, () => { if (!controller.signal.aborted) { setUnidades(null); setUnitsLoading(false); setUnitsError("Não foi possível consultar unidades físicas. Atualize as peças."); } });
    return () => controller.abort();
  }, [data, filialId, produto, individual, localId, unitPage, revision, retry]);
  const search = async (page: number) => {
    setLoading(true); setError("");
    try { setProdutos(await locaisRequest<Pagina<ProdutoLocal>>(filialId, "produtos", { ...(busca.trim() ? { busca: busca.trim() } : {}), pagina: String(page), limite: "20" })); }
    catch { setProdutos(null); setError("Não foi possível consultar peças cadastradas. Tente novamente."); }
    finally { setLoading(false); }
  };
  const selectProduct = (id: string) => {
    const next = produtos?.itens.find(p => p.id === id) ?? null;
    setProduto(next); setLocalId(""); setSaldos(null); setLocais([]); setSelecionadas([]); setUnidades(null); setUnitsError(""); setError(""); setStockLoading(!!next); setSaldoPagina(1); setUnitPage(1);
  };
  const available = saldos?.itens.filter(s => s.produtoId === produto?.id && s.disponivel > 0 && locais.some(l => l.id === s.localId && l.ativo)) ?? [];
  const review = () => {
    const count = individual ? selecionadas.length : Number(quantidade);
    if (!produto || !available.some(s => s.localId === localId && count <= s.disponivel) || !Number.isSafeInteger(count) || count < 1 || count > 2147483647) { setError("Selecione produto, local e quantidade positiva ou unidades físicas dentro do saldo disponível."); return; }
    preparar({ tipo: "pecas", input: { chaveIdempotencia: gerarUuid(), numeroVersao: data.propostaVigente!.numeroVersao, produtoId: produto.id, localId, quantidade: count, ...(individual ? { unidadesIds: selecionadas } : {}) } }, "Registrar uso real da peça", "Confirme a utilização efetiva. O servidor validará autorização, disponibilidade e efetuará a baixa no estoque.", `${produto.nome} · ${available.find(s => s.localId === localId)?.local} · Quantidade: ${count}`, () => setSelecionadas([]));
  };
  return <Card className="space-y-4 p-4 sm:p-5"><h2 className="text-lg font-semibold">Peças utilizadas</h2>
    {historyError ? <p role="alert">{historyError}</p> : !historico ? <p role="status">Carregando peças utilizadas…</p> : <>
      <p>Quantidade aplicada: {historico.resumo.quantidadeAplicada}</p>
      {historico.itens.length ? <ul aria-label="Peças utilizadas na OS" className="divide-y divide-line rounded-card border border-line">{historico.itens.map(p => <li key={p.usoId} className="xl:p-4"><ResponsiveRecordContent title={p.produtoNome} fields={[{ label: "Local", value: p.localDescricao }, { label: "Quantidade aplicada", value: p.quantidadeAplicada }, { label: "Estornada", value: p.quantidadeEstornada }, { label: "Pendente de conferência", value: p.quantidadePendente }, { label: "Versão autorizada", value: p.numeroVersao }, { label: "Data e hora", value: formatarData(p.ocorridoEm) }]} desktop={<><p className="font-semibold">{p.produtoNome} · {p.localDescricao}</p><p>Aplicada: {p.quantidadeAplicada} · Estornada: {p.quantidadeEstornada} · Pendente de conferência: {p.quantidadePendente}</p><p>Versão {p.numeroVersao} · {formatarData(p.ocorridoEm)}</p></>} /></li>)}</ul> : <p>Nenhuma peça utilizada nesta OS.</p>}
      <div className="flex flex-wrap items-center gap-3"><Button variant="secondary" disabled={disabled || pagina <= 1} onClick={() => { setHistorico(null); setPagina(n => n - 1); }}>Peças anteriores</Button><span>Página {historico.pagina}</span><Button variant="secondary" disabled={disabled || pagina * historico.limite >= historico.total} onClick={() => { setHistorico(null); setPagina(n => n + 1); }}>Próximas peças</Button></div>
    </>}
    {podeUsar ? <div className="space-y-3">
      <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); if (!loading && !disabled) void search(1); }}><label className="min-w-0 flex-1 text-sm font-medium">Buscar peça por nome<Input maxLength={100} value={busca} disabled={disabled || loading} onChange={e => setBusca(e.target.value)} /></label><Button type="submit" loading={loading} disabled={disabled}>Buscar peças cadastradas</Button></form>
      {produtos && <><label className="block text-sm font-medium">Peça cadastrada<select aria-invalid={!!error} aria-describedby={error ? errorId : undefined} className={selectClass} value={produto?.id ?? ""} disabled={disabled || loading} onChange={e => selectProduct(e.target.value)}><option value="">Selecione um produto</option>{produtos.itens.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}</select></label><div className="flex flex-wrap items-center gap-3"><Button variant="secondary" disabled={disabled || loading || produtos.pagina <= 1} onClick={() => void search(produtos.pagina - 1)}>Produtos anteriores</Button><span>Página {produtos.pagina}</span><Button variant="secondary" disabled={disabled || loading || produtos.pagina * produtos.limite >= produtos.total} onClick={() => void search(produtos.pagina + 1)}>Próximos produtos</Button></div>{!produtos.itens.length && <p>Nenhuma peça cadastrada encontrada.</p>}</>}
      {stockLoading && <p role="status">Consultando saldo por local…</p>}
      {produto && !stockLoading && saldos && <><OperationForm disabled={disabled || stockLoading || unitsLoading || !!unitsError} submitDisabled={!available.some(s => s.localId === localId) || (individual && selecionadas.length === 0)} action="Registrar uso real da peça" onReview={review}>
        <label className="block text-sm font-medium">Local de origem da peça<select required aria-invalid={!!error} aria-describedby={error ? errorId : undefined} className={selectClass} value={localId} onChange={e => { setLocalId(e.target.value); setSelecionadas([]); setUnidades(null); setUnitPage(1); setUnitsError(""); setUnitsLoading(individual && !!e.target.value); }}><option value="">Selecione um local com saldo</option>{available.map(s => <option key={s.localId} value={s.localId}>{s.local} · disponível: {s.disponivel}</option>)}</select></label>
        {!individual ? <label className="block text-sm font-medium">Quantidade efetivamente utilizada<Input required aria-invalid={!!error} aria-describedby={error ? errorId : undefined} type="number" min={1} max={2147483647} step={1} value={quantidade} onChange={e => setQuantidade(e.target.value)} /></label> : <><p>Selecione as unidades efetivamente utilizadas. Selecionadas: {selecionadas.length}</p>{unidades && <fieldset className="space-y-2"><legend>Unidades disponíveis no local</legend>{unidades.itens.filter(u => u.conferida && !u.reservada && u.classificacaoAtual === "PROPRIO_LOJA" && u.localAtualId === localId).map(u => <label key={u.id} className="flex min-h-11 cursor-pointer items-center gap-2 break-all has-disabled:cursor-not-allowed"><input type="checkbox" className="cursor-pointer disabled:cursor-not-allowed" checked={selecionadas.includes(u.id)} onChange={e => setSelecionadas(ids => e.target.checked ? [...ids, u.id] : ids.filter(id => id !== u.id))} />{u.imeis.join(" · ") || u.id}</label>)}<div className="flex flex-wrap items-center gap-3"><Button variant="secondary" disabled={unitPage <= 1} onClick={() => { setUnitsLoading(true); setUnitPage(n => n - 1); }}>Unidades anteriores</Button><span>Página {unitPage}</span><Button variant="secondary" disabled={unitPage * unidades.limite >= unidades.total} onClick={() => { setUnitsLoading(true); setUnitPage(n => n + 1); }}>Próximas unidades</Button></div></fieldset>}</>}
      </OperationForm>{!available.length && <p role="status">Sem peças disponíveis em local ativo nesta página. Cadastre a peça e registre sua entrada antes do uso.</p>}<div className="flex flex-wrap gap-3"><Button variant="secondary" disabled={disabled || saldoPagina <= 1} onClick={() => { setStockLoading(true); setLocalId(""); setSelecionadas([]); setSaldoPagina(n => n - 1); }}>Locais anteriores</Button><Button variant="secondary" disabled={disabled || saldoPagina * saldos.limite >= saldos.total} onClick={() => { setStockLoading(true); setLocalId(""); setSelecionadas([]); setSaldoPagina(n => n + 1); }}>Próximos locais</Button></div></>}
      {unitsLoading && <p role="status">Consultando unidades físicas…</p>}{unitsError && <p role="alert">{unitsError}</p>}{error && <p id={errorId} role="alert">{error}</p>}
      <p className="text-sm text-muted">Sem reserva antecipada. A validação final de saldo e unidades ocorre no servidor.</p>
      <div className="flex flex-wrap gap-3"><Link className="min-h-11 text-primary underline focus-visible:outline-2" href={`/app/produtos?filialId=${filialId}`}>Consultar cadastro de produtos</Link><Link className="min-h-11 text-primary underline focus-visible:outline-2" href={`/app/estoque?filialId=${filialId}&aba=registro`}>Registrar entrada no estoque</Link></div>
    </div> : <p>O uso real de peças exige execução em andamento, autorização vigente e técnico atribuído ou administrador.</p>}
    <Button variant="secondary" disabled={disabled} onClick={() => { setHistorico(null); setSaldos(null); setUnidades(null); setSelecionadas([]); setLocalId(""); setError(""); setUnitsError(""); setStockLoading(!!produto); setRetry(n => n + 1); }}>Atualizar peças</Button>
  </Card>;
}
