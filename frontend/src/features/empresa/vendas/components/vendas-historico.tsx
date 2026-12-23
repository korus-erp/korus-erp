"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { VendaSituacao } from "./venda-situacao";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { formatarSaldo } from "@/features/empresa/caixas/model/caixa";
import { buscarClienteHistorico, consultarHistorico, resumoVazio, type Resultado } from "../services/historico-http";
import { filtrosIniciais, lerFiltrosVendas, parametrosHistorico, type Filtros } from "../model/filtros-historico";
import { documentoClienteValido } from "../../model/documento-cliente";
import { dataVenda, rotuloVenda, estadosVenda } from "../model/historico";
import { selectPdvInterativo } from "./select-pdv";

export function VendasHistorico({ filialId, clientesHabilitados, initialQuery = {} }: { filialId: string; clientesHabilitados: boolean; initialQuery?: Record<string, string> }) {
  const [filtros, setFiltros] = useState<Filtros>(() => {
    const source = typeof window === "undefined" ? new URLSearchParams(initialQuery) : new URLSearchParams(window.location.search);
    if (!clientesHabilitados) source.delete("clienteId");
    return lerFiltrosVendas(source);
  });
  const [aplicados, setAplicados] = useState(filtros);
  const [dados, setDados] = useState<Resultado | null>(null);
  const [vendedores, setVendedores] = useState<{ id: string; nome: string }[]>([]);
  const [ocupado, setOcupado] = useState(true);
  const [erro, setErro] = useState("");
  const [revisao, setRevisao] = useState(0);
  const sequencia = useRef(0);
  useEffect(() => {
    const seq = ++sequencia.current;
    const abort = new AbortController();
    async function carregar() {
      setOcupado(true); setErro(""); setDados(null);
      try {
        let clienteId = clientesHabilitados ? aplicados.clienteId : "";
        if (clientesHabilitados && aplicados.documento.trim()) {
          const cliente = await buscarClienteHistorico(filialId, aplicados.documento.trim(), abort.signal);
          if (abort.signal.aborted || seq !== sequencia.current) return;
          if (!cliente) {
            setDados({ itens: [], total: 0, pagina: 1, limite: 20, resumo: resumoVazio });
            return;
          }
          clienteId = cliente.id;
        }
        const params = parametrosHistorico(aplicados, clienteId);
        const retorno = new URLSearchParams(params);
        retorno.set("filialId", filialId);
        window.history.replaceState(window.history.state, "", window.location.pathname + "?" + retorno);
        const resposta = await consultarHistorico(filialId, aplicados, params, abort.signal);
        if (!abort.signal.aborted && seq === sequencia.current) {
          setDados(resposta);
          setVendedores((resposta.vendedores ?? []).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")));
        }
      } catch { if (!abort.signal.aborted && seq === sequencia.current) setErro("Não foi possível consultar as vendas. Confira seu acesso e tente novamente."); }
      finally { if (!abort.signal.aborted && seq === sequencia.current) setOcupado(false); }
    }
    void carregar();
    return () => abort.abort();
  }, [filialId, clientesHabilitados, aplicados, revisao]);
  function aplicar(novos: Filtros) {
    setFiltros(novos); setAplicados(novos);
  }
  const resumo = dados?.resumo ?? resumoVazio;
  const indicadores = [
    ["Vendas exibidas", dados?.total ?? 0],
    ["Concluídas", resumo.concluidas],
    ["Com devolução", resumo.comDevolucao],
    ["Canceladas", resumo.canceladas],
  ] as const;
  return <section aria-labelledby="historico-titulo" className="space-y-4">
    <div><h2 id="historico-titulo" className="text-xl font-semibold">Histórico de vendas</h2></div>
    {dados && <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Resumo das vendas filtradas">
      {indicadores.map(([label, valor]) => <Card key={label} className="p-4">
        <p className="text-sm text-muted">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{valor}</p>
      </Card>)}
    </div>}
    <Card>
      <form className="grid gap-4 border-b border-line p-4 sm:grid-cols-2 xl:grid-cols-3" onSubmit={event => {
        event.preventDefault();
        if (clientesHabilitados && filtros.documento.trim() && !documentoClienteValido(filtros.documento)) { setErro("Informe um CPF ou CNPJ válido."); return; }
        aplicar({ ...filtros, pagina: 1 });
      }}>
        <label className="grid gap-1 text-sm">Data inicial<Input type="date" value={filtros.inicio} max={filtros.fim || undefined} onChange={e => setFiltros({ ...filtros, inicio: e.target.value })} /></label>
        <label className="grid gap-1 text-sm">Data final<Input type="date" min={filtros.inicio || undefined} value={filtros.fim} onChange={e => setFiltros({ ...filtros, fim: e.target.value })} /></label>
        <label className="grid gap-1 text-sm">Situação<select className={selectPdvInterativo} value={filtros.estado} onChange={e => setFiltros({ ...filtros, estado: e.target.value })}><option value="">Todas</option>{Object.entries(estadosVenda).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        {clientesHabilitados && <label className="grid gap-1 text-sm">CPF ou CNPJ<Input value={filtros.documento} maxLength={32} placeholder={filtros.clienteId ? "Cliente filtrado; Limpar para remover" : undefined} autoComplete="off" aria-invalid={erro === "Informe um CPF ou CNPJ válido."} aria-describedby={erro ? "historico-erro" : undefined} onChange={e => setFiltros({ ...filtros, documento: e.target.value, clienteId: "" })} /></label>}
        <label className="grid gap-1 text-sm">Vendedor<select className={selectPdvInterativo} value={filtros.vendedorId || (filtros.vendedorNome ? "legado" : "")} onChange={e => setFiltros({ ...filtros, vendedorId: e.target.value, vendedorNome: "" })}>
          <option value="">Todos</option>
          {filtros.vendedorNome && <option value="legado" disabled>{filtros.vendedorNome}</option>}
          {filtros.vendedorId && !vendedores.some(v => v.id === filtros.vendedorId) && <option value={filtros.vendedorId}>Vendedor selecionado</option>}
          {vendedores.map(v => <option key={v.id} value={v.id}>{v.nome}</option>)}
        </select></label>
        <div className="flex flex-wrap items-end gap-3"><Button type="submit" loading={ocupado}>Pesquisar</Button><Button variant="secondary" disabled={ocupado} onClick={() => aplicar(filtrosIniciais)}>Limpar</Button></div>
      </form>
      {erro && <div className="space-y-3 p-4"><p id="historico-erro" role="alert" className="text-sm text-danger">{erro}</p><Button variant="secondary" onClick={() => setRevisao(x => x + 1)}>Tentar novamente</Button></div>}
      {ocupado ? <LoadingState spinnerOnly message="Consultando vendas…" /> : dados && <>
        {!dados.itens.length ? <div className="p-4"><EmptyState title="Nenhuma venda encontrada" description="Revise os filtros ou inicie um atendimento." /></div> : <Table aria-label="Vendas da filial"><TableHeader><TableRow>
          <TableHead>Venda</TableHead><TableHead>Data e hora</TableHead>{clientesHabilitados && <TableHead mobileFullWidth>Cliente / documento</TableHead>}<TableHead>Vendedor</TableHead><TableHead>Total original</TableHead><TableHead>Situação</TableHead><TableHead mobileRole="actions">Ações</TableHead>
        </TableRow></TableHeader><TableBody>{dados.itens.map(venda => <TableRow key={venda.id}>
          <TableCell>{rotuloVenda(venda.id)}</TableCell><TableCell>{dataVenda(venda.criadaEm)}</TableCell>
          {clientesHabilitados && <TableCell>{venda.cliente?.nome || (venda.cliente ? "Cliente identificado" : "Cliente não identificado")}<span className="block text-xs text-muted">{venda.cliente?.cpf ?? venda.cliente?.cnpj}</span></TableCell>}
          <TableCell>{venda.vendedor?.nome ?? "Nome indisponível"}</TableCell><TableCell>{venda.totalLiquido ? formatarSaldo(venda.totalLiquido) : "Em formação"}</TableCell><TableCell><VendaSituacao estado={venda.estado} /></TableCell>
          <TableCell><Link className="inline-flex min-h-11 items-center rounded-control px-3 font-semibold text-interactive underline focus-visible:outline-2 focus-visible:outline-interactive" href={`/app/vendas/${venda.id}?filialId=${filialId}&retorno=${encodeURIComponent("/app/vendas" + (typeof window === "undefined" ? "" : window.location.search))}`}>Detalhes<span className="sr-only"> de {rotuloVenda(venda.id)}</span></Link></TableCell>
        </TableRow>)}</TableBody></Table>}
        <nav aria-label="Paginação de vendas" className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-4 text-sm"><span>{dados.total} venda(s) encontrada(s) · Página {dados.pagina} de {Math.max(1, Math.ceil(dados.total / dados.limite))}</span>
          <div className="flex gap-3"><Button variant="secondary" disabled={dados.pagina <= 1} onClick={() => aplicar({ ...aplicados, pagina: aplicados.pagina - 1 })}>Anterior</Button><Button variant="secondary" disabled={dados.pagina * dados.limite >= dados.total} onClick={() => aplicar({ ...aplicados, pagina: aplicados.pagina + 1 })}>Próxima</Button></div></nav>
      </>}
    </Card>
  </section>;
}
