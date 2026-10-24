"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogFooter } from "@/components/ui/dialog";
import type { Local, ProdutoLocal, MovimentoLocal, SaldoLocal, Pagina } from "../model/local";
import { locaisRequest } from "../services/locais-http";

const selectClass = "min-h-10 w-full cursor-pointer rounded-control border border-line bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed";
const empty = <T,>(): Pagina<T> => ({ itens: [], total: 0, pagina: 1, limite: 20 });
function Paginacao({ pagina, total, change, disabled }: { pagina: number; total: number; change: (pagina: number) => void; disabled: boolean }) {
  return <div className="flex items-center gap-3"><Button variant="secondary" disabled={disabled || pagina <= 1} onClick={() => change(pagina - 1)}>Anterior</Button>
    <span>Página {pagina} · {total} registros</span><Button variant="secondary" disabled={disabled || pagina * 20 >= total} onClick={() => change(pagina + 1)}>Próxima</Button></div>;
}
export function LocaisScreen({ administrador, filialVinculada, inicial = {} }: {
  administrador: boolean; filialVinculada: string | null; inicial?: Record<string, string>;
}) {
  const router = useRouter();
  const filial = filialVinculada ?? inicial.filialId ?? "";
  const [busca, setBusca] = useState(inicial.busca ?? "");
  const [ativo, setAtivo] = useState(inicial.ativo ?? "");
  const [pagina, setPagina] = useState(Number(inicial.pagina) || 1);
  const [saldoPagina, setSaldoPagina] = useState(1);
  const [historicoPagina, setHistoricoPagina] = useState(1);
  const [localFiltro, setLocalFiltro] = useState(inicial.localId ?? "");
  const [produtoFiltro, setProdutoFiltro] = useState(inicial.produtoId ?? "");
  const [locais, setLocais] = useState(empty<Local>);
  const [opcoes, setOpcoes] = useState<Local[]>([]);
  const [rotulosLocais, setRotulosLocais] = useState<Record<string, string>>({});
  const [produtos, setProdutos] = useState<ProdutoLocal[]>([]);
  const [rotulosProdutos, setRotulosProdutos] = useState<Record<string, string>>({});
  const [buscaProduto, setBuscaProduto] = useState("");
  const [buscaLocal, setBuscaLocal] = useState("");
  const [filtrosLocais, setFiltrosLocais] = useState({ busca, ativo });
  const [filtrosSaldos, setFiltrosSaldos] = useState({ produtoId: produtoFiltro, localId: localFiltro, buscaProduto: "", buscaLocal: "" });
  const [saldos, setSaldos] = useState(empty<SaldoLocal>);
  const [historico, setHistorico] = useState(empty<MovimentoLocal>);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState("");
  const [versao, setVersao] = useState(0);
  const [edicao, setEdicao] = useState<Local | null>(null);
  const [codigo, setCodigo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [confirmacao, setConfirmacao] = useState<Local | null>(null);
  const [produto, setProduto] = useState("");
  const [origem, setOrigem] = useState("");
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
    for (const [key, value] of Object.entries({ filialId: administrador ? filial : "", ...filtrosLocais, pagina: String(pagina), localId: filtrosSaldos.localId, produtoId: filtrosSaldos.produtoId }))
      if (value) params.set(key, value);
    router.replace(`/app/locais?${params}`, { scroll: false });
  }, [administrador, filial, filtrosLocais, pagina, filtrosSaldos, router]);
  useEffect(() => {
    if (!filial) return;
    let atual = true;
    const timer = setTimeout(() => {
      setLoading(true); setErro("");
      const filtro = { ...(filtrosSaldos.localId ? { localId: filtrosSaldos.localId } : {}), ...(filtrosSaldos.produtoId ? { produtoId: filtrosSaldos.produtoId } : {}) };
      Promise.all([
        locaisRequest<Pagina<Local>>(filial, "", { pagina: String(pagina), ...(filtrosLocais.busca ? { busca: filtrosLocais.busca } : {}), ...(filtrosLocais.ativo ? { ativo: filtrosLocais.ativo } : {}) }),
        locaisRequest<Pagina<SaldoLocal>>(filial, "saldos", { ...filtro, pagina: String(saldoPagina) }),
        locaisRequest<Pagina<MovimentoLocal>>(filial, "movimentos", { ...filtro, pagina: String(historicoPagina) }),
      ]).then(([l, s, h]) => { if (atual) { setLocais(l); setSaldos(s); setHistorico(h); } })
        .catch(error => { if (atual) { setErro(error.message); setLocais(empty()); setSaldos(empty()); setHistorico(empty()); } })
        .finally(() => { if (atual) setLoading(false); });
    }, 200);
    return () => { atual = false; clearTimeout(timer); };
  }, [filial, pagina, saldoPagina, historicoPagina, filtrosLocais, filtrosSaldos, versao]);
  useEffect(() => {
    if (!filial) return;
    let atual = true;
    const timer = setTimeout(() => {
      Promise.all([
        locaisRequest<Pagina<Local>>(filial, "", { limite: "100", ...(filtrosSaldos.buscaLocal ? { busca: filtrosSaldos.buscaLocal } : {}) }),
        locaisRequest<Pagina<ProdutoLocal>>(filial, "produtos", { limite: "100", ...(filtrosSaldos.buscaProduto ? { busca: filtrosSaldos.buscaProduto } : {}) }),
      ]).then(([l, p]) => { if (atual) {
        setOpcoes(l.itens); setProdutos(p.itens);
        setRotulosLocais(anteriores => ({ ...anteriores, ...Object.fromEntries(l.itens.map(local => [local.id, `${local.codigo} · ${local.descricao}`])) }));
        setRotulosProdutos(anteriores => ({ ...anteriores, ...Object.fromEntries(p.itens.map(produto => [produto.id, produto.nome])) }));
      } })
        .catch(error => { if (atual) setErro(error.message); });
    }, 200);
    return () => { atual = false; clearTimeout(timer); };
  }, [filial, filtrosSaldos, versao]);
  function buscarLocais(event: FormEvent) {
    event.preventDefault();
    setPagina(1);
    setFiltrosLocais({ busca: busca.trim(), ativo });
  }
  function buscarSaldos(event: FormEvent) {
    event.preventDefault();
    setSaldoPagina(1); setHistoricoPagina(1);
    setFiltrosSaldos({ produtoId: produtoFiltro, localId: localFiltro, buscaProduto: buscaProduto.trim(), buscaLocal: buscaLocal.trim() });
  }
  function limparBuscaLocais() {
    setBusca(""); setAtivo(""); setPagina(1);
    setFiltrosLocais({ busca: "", ativo: "" });
  }
  function limparBuscaSaldos() {
    setBuscaProduto(""); setBuscaLocal(""); setProdutoFiltro(""); setLocalFiltro("");
    setSaldoPagina(1); setHistoricoPagina(1);
    setFiltrosSaldos({ produtoId: "", localId: "", buscaProduto: "", buscaLocal: "" });
  }
  async function executar(operation: () => Promise<void>) {
    if (envio.current) return;
    envio.current = true; setBusy(true); setErro(""); setSucesso("");
    try { await operation(); setSucesso("Operação confirmada."); setVersao(v => v + 1); }
    catch (error) { setErro(error instanceof Error ? error.message : "Não foi possível concluir."); }
    finally { envio.current = false; setBusy(false); }
  }
  function salvar(event: FormEvent) {
    event.preventDefault();
    void executar(async () => {
      await locaisRequest(filial, edicao?.id ?? "", {}, edicao ? { descricao } : { codigo, descricao }, edicao ? "PATCH" : "POST");
      setCodigo(""); setDescricao(""); setEdicao(null);
    });
  }
  function mover(event: FormEvent) {
    event.preventDefault();
    void executar(async () => {
      const body = { produtoId: produto, origemLocalId: origem, destinoLocalId: destino, quantidade: Number(quantidade),
        ...(observacao.trim() ? { observacao } : {}), ...(original ? { movimentoOriginalId: original, justificativa } : {}) };
      const conteudo = JSON.stringify({ filial, ...body });
      if (tentativa.current?.conteudo !== conteudo) tentativa.current = { conteudo, chave: crypto.randomUUID() };
      await locaisRequest(filial, "movimentos", {}, { ...body, chaveIdempotencia: tentativa.current.chave });
      tentativa.current = null; setOriginal(""); setJustificativa(""); setObservacao("");
    });
  }
  function corrigir(m: MovimentoLocal) {
    setRotulosLocais(anteriores => ({ ...anteriores, [m.origemLocalId]: m.origem, [m.destinoLocalId]: m.destino }));
    setRotulosProdutos(anteriores => ({ ...anteriores, [m.produtoId]: m.produto }));
    setProduto(m.produtoId); setOrigem(m.destinoLocalId); setDestino(m.origemLocalId);
    setQuantidade(String(m.quantidade)); setOriginal(m.id); setJustificativa("");
    document.getElementById("movimentar-locais")?.focus();
  }
  const blocked = loading || busy;
  return <main className="space-y-6" aria-busy={blocked}>
    <header><h1 className="text-2xl font-semibold">Locais de estoque</h1><p>Organize as posições físicas da filial e acompanhe suas quantidades.</p></header>
    {erro && <p role="alert">{erro}</p>}{sucesso && <p role="status">{sucesso}</p>}
    {!filial ? <Card className="p-5 sm:p-8">
      <EmptyState title="Selecione uma filial para consultar locais de estoque" description="" />
    </Card> : <>
      <section className="space-y-3 rounded-card border border-line bg-surface p-4">
        <h2 className="text-lg font-semibold">Cadastro de locais</h2>
        {administrador && <form aria-label="Cadastrar ou editar local" className="grid gap-3 border-b border-line pb-4 sm:grid-cols-3" onSubmit={salvar}>
          <label>Código<Input required maxLength={30} pattern="[A-Za-z0-9_-]+" value={codigo} disabled={busy || Boolean(edicao)} onChange={e => setCodigo(e.target.value)} /></label>
          <label>Descrição<Input required maxLength={120} value={descricao} disabled={busy} onChange={e => setDescricao(e.target.value)} /></label>
          <div className="flex items-end gap-2"><Button type="submit" loading={busy}>{!edicao && <Plus aria-hidden="true" className="h-4 w-4" />}{edicao ? "Salvar descrição" : "Novo local"}</Button>{edicao && <Button variant="secondary" disabled={busy} onClick={() => { setEdicao(null); setCodigo(""); setDescricao(""); }}>Cancelar edição</Button>}</div>
        </form>}
        <form aria-label="Buscar locais cadastrados" className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto_auto]" onSubmit={buscarLocais}>
          <label>Pesquisar código ou descrição<Input value={busca} onChange={e => setBusca(e.target.value)} /></label>
          <label>Estado<select className={selectClass} value={ativo} onChange={e => setAtivo(e.target.value)}><option value="">Todos</option><option value="true">Ativos</option><option value="false">Inativos</option></select></label>
          <Button type="submit" disabled={blocked}>Buscar</Button>
          <Button type="button" variant="ghost" disabled={blocked} onClick={limparBuscaLocais}>Limpar Busca</Button>
        </form>
        {loading && <p role="status">Carregando locais e saldos…</p>}
        {!loading && !erro && locais.total === 0 && <p>Nenhum local encontrado.</p>}
        <div className="overflow-hidden rounded-control border border-line">
          <Table>
            <TableCaption className="sr-only">Locais da filial</TableCaption>
            <TableHeader><TableRow>
              <TableHead className="w-40">Código</TableHead>
              <TableHead>Descrição</TableHead>
              <TableHead className="w-40">Estado</TableHead>
              <TableHead className="w-52 text-right">Ações</TableHead>
            </TableRow></TableHeader>
            <TableBody>{locais.itens.map(l => <TableRow key={l.id}>
              <TableCell className="font-mono text-xs font-semibold">{l.codigo}</TableCell>
              <TableCell className="min-w-48 whitespace-normal">{l.descricao}</TableCell>
              <TableCell><div className="flex flex-wrap gap-2">
                <Badge tone={l.ativo ? "success" : "neutral"}>{l.ativo ? "Ativo" : "Inativo"}</Badge>
                {l.protegido && <Badge>Protegido</Badge>}
              </div></TableCell>
              <TableCell>{administrador && !l.protegido ? <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" aria-label={`Editar ${l.codigo}`} disabled={blocked} onClick={() => { setEdicao(l); setCodigo(l.codigo); setDescricao(l.descricao); }}>Editar</Button>
                <Button size="sm" variant="secondary" aria-label={`${l.ativo ? "Inativar" : "Reativar"} ${l.codigo}`} disabled={blocked} onClick={() => setConfirmacao(l)}>{l.ativo ? "Inativar" : "Reativar"}</Button>
              </div> : <span className="block text-right text-sm text-muted">{l.protegido ? "Local protegido" : "Somente leitura"}</span>}</TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </div>
        <Paginacao pagina={pagina} total={locais.total} change={setPagina} disabled={blocked} />
      </section>
      <section className="space-y-3 rounded-card border border-line bg-surface p-4">
        <h2 className="text-lg font-semibold">Produtos e saldos por local</h2>
        <form aria-label="Buscar produtos e saldos por local" className="space-y-3" onSubmit={buscarSaldos}>
        <div className="grid gap-3 sm:grid-cols-2"><label>Pesquisar produto para seleção<Input value={buscaProduto} onChange={e => setBuscaProduto(e.target.value)} /></label>
          <label>Pesquisar local para seleção<Input value={buscaLocal} onChange={e => setBuscaLocal(e.target.value)} /></label></div>
        <p className="text-sm">Seletores exibem até 100 resultados. Refine a pesquisa se necessário.</p>
        <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]"><label>Filtrar produto<select className={selectClass} value={produtoFiltro} onChange={e => setProdutoFiltro(e.target.value)}>
          <option value="">Todos os produtos</option>{produtoFiltro && !produtos.some(p => p.id === produtoFiltro) && <option value={produtoFiltro}>{rotulosProdutos[produtoFiltro] ?? produtoFiltro}</option>}{produtos.map(p => <option key={p.id} value={p.id}>{p.nome}</option>)}</select></label>
          <label>Filtrar local<select className={selectClass} value={localFiltro} onChange={e => setLocalFiltro(e.target.value)}><option value="">Todos os locais</option>{localFiltro && !opcoes.some(l => l.id === localFiltro) && <option value={localFiltro}>{rotulosLocais[localFiltro] ?? localFiltro}</option>}{opcoes.map(l => <option key={l.id} value={l.id}>{l.codigo} · {l.descricao}</option>)}</select></label>
          <Button type="submit" disabled={blocked}>Buscar</Button>
          <Button type="button" variant="ghost" disabled={blocked} onClick={limparBuscaSaldos}>Limpar Busca</Button>
        </div>
        </form>
        {!loading && !erro && !saldos.total && <p>Nenhum saldo registrado para os filtros.</p>}
        <div className="overflow-hidden rounded-control border border-line"><Table>
          <TableCaption className="sr-only">Saldos por local</TableCaption>
          <TableHeader><TableRow><TableHead>Produto</TableHead><TableHead>Local</TableHead><TableHead className="w-36 text-right">Quantidade</TableHead></TableRow></TableHeader>
          <TableBody>{saldos.itens.map(s => <TableRow key={`${s.produtoId}-${s.localId}`}>
            <TableCell className="font-medium">{s.produto}</TableCell><TableCell>{s.local}</TableCell><TableCell className="text-right tabular-nums">{s.quantidade}</TableCell>
          </TableRow>)}</TableBody>
        </Table></div>
        <Paginacao pagina={saldoPagina} total={saldos.total} change={setSaldoPagina} disabled={blocked} />
      </section>
      <section className="space-y-3 rounded-card border border-line bg-surface p-4">
        <h2 id="movimentar-locais" tabIndex={-1} className="text-lg font-semibold">{original ? "Movimentação corretiva" : "Movimentar entre locais"}</h2>
        <p>Movimentações preservam o total da filial. Produtos por unidades exigem a integração de unidades físicas.</p>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={mover}><fieldset className="contents" disabled={busy}>
          <label>Produto<select required className={selectClass} value={produto} onChange={e => setProduto(e.target.value)} disabled={Boolean(original)}><option value="">Selecione</option>
            {produto && !produtos.some(p => p.id === produto) && <option value={produto}>{rotulosProdutos[produto] ?? produto}</option>}
            {produtos.map(p => <option key={p.id} value={p.id} disabled={p.controleEstoque === "UNIDADES"}>{p.nome}{p.controleEstoque === "UNIDADES" ? " · Por unidades" : ""}</option>)}</select></label>
          <label>Quantidade<Input type="number" required min={1} max={2147483647} step={1} value={quantidade} onChange={e => setQuantidade(e.target.value)} /></label>
          <label>Local de origem<select required className={selectClass} value={origem} onChange={e => { setOrigem(e.target.value); if (e.target.value === destino) setDestino(""); }}><option value="">Selecione explicitamente</option>{origem && !opcoes.some(l => l.id === origem && l.ativo) && <option value={origem}>{rotulosLocais[origem] ?? origem}</option>}{opcoes.filter(l => l.ativo).map(l => <option key={l.id} value={l.id}>{l.codigo} · {l.descricao}</option>)}</select></label>
          <label>Local de destino<select required className={selectClass} value={destino} onChange={e => setDestino(e.target.value)}><option value="">Selecione explicitamente</option>{destino && destino !== origem && !opcoes.some(l => l.id === destino && l.ativo) && <option value={destino}>{rotulosLocais[destino] ?? destino}</option>}{opcoes.filter(l => l.ativo && l.id !== origem).map(l => <option key={l.id} value={l.id}>{l.codigo} · {l.descricao}</option>)}</select></label>
          <label>Observação (opcional)<Input maxLength={1000} value={observacao} onChange={e => setObservacao(e.target.value)} /></label>
          {original && <><p>Movimento original: {original}</p><label>Justificativa da correção<Input required maxLength={500} value={justificativa} onChange={e => setJustificativa(e.target.value)} /></label></>}
          <div className="flex items-end gap-2"><Button type="submit" loading={busy}>Confirmar movimentação</Button>{original && <Button variant="secondary" onClick={() => { setOriginal(""); setJustificativa(""); }}>Cancelar correção</Button>}</div>
        </fieldset></form>
      </section>
      <section className="space-y-3 rounded-card border border-line bg-surface p-4"><h2 className="text-lg font-semibold">Histórico entre locais</h2>
        {!loading && !erro && !historico.total && <p>Nenhuma movimentação entre locais para os filtros.</p>}
        <div className="overflow-hidden rounded-control border border-line"><Table>
          <TableCaption className="sr-only">Movimentações entre locais</TableCaption>
          <TableHeader><TableRow>{["Data e hora", "Produto", "Origem", "Destino", "Quantidade", "Responsável", "Correção", "Ação"].map(t => <TableHead key={t} className={t === "Quantidade" || t === "Ação" ? "text-right" : undefined}>{t}</TableHead>)}</TableRow></TableHeader>
          <TableBody>{historico.itens.map(m => <TableRow key={m.id}>
            <TableCell className="whitespace-nowrap">{new Date(m.ocorridoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</TableCell>
            <TableCell className="font-medium">{m.produto}</TableCell><TableCell>{m.origem}</TableCell><TableCell>{m.destino}</TableCell>
            <TableCell className="text-right tabular-nums">{m.quantidade}</TableCell><TableCell>{m.responsavel}</TableCell><TableCell className="font-mono text-xs">{m.movimentoOriginalId ?? "—"}</TableCell>
            <TableCell className="text-right"><Button size="sm" variant="secondary" disabled={blocked} onClick={() => corrigir(m)}>Corrigir movimento {m.id.slice(0, 8)}</Button></TableCell>
          </TableRow>)}</TableBody>
        </Table></div>
        <Paginacao pagina={historicoPagina} total={historico.total} change={setHistoricoPagina} disabled={blocked} />
      </section>
    </>}
    <Dialog open={Boolean(confirmacao)} onOpenChange={open => { if (!open && !busy) setConfirmacao(null); }}><DialogContent>
      <DialogHeader><DialogTitle>{confirmacao?.ativo ? "Inativar" : "Reativar"} local {confirmacao?.codigo}</DialogTitle>
        <DialogDescription>{confirmacao?.ativo ? "O local deixará de aceitar operações. A inativação só será confirmada se não houver saldo." : "O local voltará a aceitar operações na filial."}</DialogDescription></DialogHeader>
      <DialogBody><p>{confirmacao?.descricao}</p>{erro && <p role="alert">{erro}</p>}</DialogBody><DialogFooter><Button variant="secondary" disabled={busy} onClick={() => setConfirmacao(null)}>Cancelar</Button>
        <Button loading={busy} onClick={() => { if (confirmacao) void executar(async () => { await locaisRequest(filial, confirmacao.id, {}, { ativo: !confirmacao.ativo }, "PATCH"); setConfirmacao(null); }); }}>Confirmar mudança de estado</Button></DialogFooter>
    </DialogContent></Dialog>
  </main>;
}
