"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Clock, Plus, Search, ShieldCheck, ShoppingCart } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { VendaSituacao } from "./venda-situacao";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MaskedInput } from "@/components/ui/masked-input";
import { PageTitle } from "@/components/ui/page-title";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RecordActions } from "@/components/ui/record-actions";
import { ResponsiveRecordContent } from "@/components/ui/record-card";
import { useToast } from "@/components/ui/toast";
import { caixaUrl, listarCaixas } from "@/features/empresa/caixas/services/caixas-http";
import { formatarDataCaixa, formatarSaldo, rotuloCaixa, type CaixaResumo } from "@/features/empresa/caixas/model/caixa";
import { documentoClienteValido } from "../../model/documento-cliente";
import { consultarCliente } from "@/features/empresa/clientes/services/clientes-http";
import { documentoFormatado } from "@/features/empresa/clientes/model/cliente";
import { PdvFinanceiro } from "./pdv-financeiro";
import { PdvAprovacoes } from "./pdv-aprovacoes";
import {
  consultar, consultarLista, ErroPdv, solicitarPdv,
  type ItemVenda, type Produto, type Resultado, type Saldo, type Unidade, type VendaDetalhe,
} from "../services/pdv-http";

type Escolha = { produto: Produto; saldos: Saldo[]; localId: string; quantidade: string;
  unidades: Unidade[]; selecionadas: string[]; item?: ItemVenda; leitura?: Unidade };
type Modal = "busca" | "item" | "cliente" | "cancelar";
const selectClass = "min-h-11 w-full rounded-control border border-line bg-surface py-2 pl-3 pr-10 focus-visible:outline-2 focus-visible:outline-interactive";
const campo = "grid gap-1.5 text-sm font-medium";
const erroOperacaoPendente = "Repita a operação anterior para confirmar o resultado.";
const erroPadrao = "Não foi possível completar a operação. Tente novamente.";
const erroQuantidade = "Informe uma quantidade disponível no local ou selecione as unidades físicas.";
const moeda = (valor: string, quantidade = 1) => {
  const centavos = BigInt(valor.replace(".", "")) * BigInt(quantidade);
  const cem = BigInt(100);
  return formatarSaldo(String(centavos / cem) + "." + String(centavos % cem).padStart(2, "0"));
};
const peloId = <T extends { id: string }>(itens: T[]) => Object.fromEntries(itens.map(item => [item.id, item]));

function assinaturaComando(path: string, method: string, versao: number | undefined, dados: Record<string, unknown> = {}) {
  return JSON.stringify([path, method, versao, dados]);
}

export function PdvScreen({ carrinho, usuarioId, filialId, filialNome, empresaNome, vendedor, administrador = false, clientesHabilitados, historico, clienteSelecionado: selecao }: { carrinho?: string; usuarioId?: string; clientesHabilitados: boolean; filialId: string; filialNome?: string; empresaNome?: string; vendedor: string; administrador?: boolean; historico?: ReactNode; clienteSelecionado?: { empresaId: string; id: string } }) {
  const notify = useToast();
  const [retomada, retomar] = useState(carrinho ? "carregando" : "pronta");
  const [caixas, setCaixas] = useState<CaixaResumo[] | null>(null);
  const [erroCaixas, setErroCaixas] = useState(false);
  const [revisaoCaixas, revisarCaixas] = useState(0);
  const [caixa, setCaixa] = useState("");
  const [venda, setVenda] = useState<VendaDetalhe | null>(null);
  const [checkout, setCheckout] = useState(false);
  const [financeiroProtegido, setFinanceiroProtegido] = useState(false);
  const [fila, setFila] = useState(false);
  const cadastroInformado = useRef<{ documento: string; nome: string; telefone: string } | null>(null);
  const [agora, setAgora] = useState(0);
  useEffect(() => {
    if (!carrinho) return;
    const controller = new AbortController();
    void solicitarPdv<VendaDetalhe & { vendedorId: string }>(filialId, "/" + carrinho, { signal: controller.signal })
      .then(atual => {
        if (controller.signal.aborted) return;
        if (atual.id !== carrinho || (!administrador && (!usuarioId || atual.vendedorId !== usuarioId)) ||
          !["EM_ANDAMENTO", "AGUARDANDO_APROVACAO_DESCONTO"].includes(atual.estado)) {
          retomar("negada");
          return;
        }
        setVenda(atual);
        setAgora(Date.now());
        retomar("pronta");
      })
      .catch(() => { if (!controller.signal.aborted) retomar("negada"); });
    return () => controller.abort();
  }, [administrador, carrinho, filialId, usuarioId]);
  const [modal, setModal] = useState<Modal | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [resultados, setResultados] = useState<Produto[] | null>(null);
  const [escolha, setEscolha] = useState<Escolha | null>(null);
  const [documento, setDocumento] = useState("");
  const [nome, setNome] = useState("");
  const [selecaoCarregada, setClienteSelecionado] = useState<{ id: string; empresaId: string; filialId: string; documento: string; nome: string }>();
  const selecaoClienteId = selecao?.id;
  const empresaClienteId = selecao?.empresaId;
  const clienteSelecionado = selecaoCarregada && selecaoCarregada.id === selecaoClienteId &&
    selecaoCarregada.empresaId === empresaClienteId && selecaoCarregada.filialId === filialId ? selecaoCarregada : undefined;
  const [telefone, setTelefone] = useState("");
  const [locais, setLocais] = useState<Record<string, string>>({});
  const [unidadesConhecidas, setUnidadesConhecidas] = useState<Record<string, Unidade>>({});
  const [produtosConhecidos, setProdutosConhecidos] = useState<Record<string, Produto>>({});
  const buscaInput = useRef<HTMLInputElement>(null);
  const tituloCaixas = useRef<HTMLHeadingElement>(null);
  const pendente = useRef(false);
  const [comandoIncerto, setComandoIncerto] = useState<{ assinatura: string; chave: string; removendoCliente?: boolean } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void listarCaixas(caixaUrl(filialId, "", new URLSearchParams({ estado: "ABERTO" })), controller.signal)
      .then(dados => { if (!controller.signal.aborted) setCaixas(dados.itens); })
      .catch(() => { if (!controller.signal.aborted) setErroCaixas(true); });
    return () => controller.abort();
  }, [filialId, revisaoCaixas]);

  useEffect(() => {
    if (!clientesHabilitados || !selecaoClienteId || !empresaClienteId) return;
    const controller = new AbortController();
    void consultarCliente({ empresaId: empresaClienteId, filialId }, selecaoClienteId, controller.signal)
      .then((cliente) => {
        if (!controller.signal.aborted) {
          const documento = documentoFormatado(cliente);
          if (documento) setClienteSelecionado({ id: cliente.id, empresaId: empresaClienteId, filialId, documento, nome: cliente.nome ?? "" });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setErro("Não foi possível carregar o cliente selecionado. O atendimento pode continuar.");
      });
    return () => controller.abort();
  }, [clientesHabilitados, empresaClienteId, filialId, selecaoClienteId]);

  const expiraEm = venda?.expiraEm;
  useEffect(() => {
    if (!expiraEm) return;
    const timer = setInterval(() => setAgora(Date.now()), 500);
    return () => clearInterval(timer);
  }, [expiraEm]);

  useEffect(() => {
    if (modal !== "busca" || ocupado) return;
    const frame = requestAnimationFrame(() => buscaInput.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [modal, ocupado]);

  const restante = expiraEm ? Math.max(0, Math.ceil((Date.parse(expiraEm) - agora) / 1000)) : null;
  const editavel = venda?.estado === "EM_ANDAMENTO" && restante !== 0 && !financeiroProtegido;

  async function executar(acao: () => Promise<void>, mensagemConflito?: string) {
    if (pendente.current) return;
    pendente.current = true;
    setOcupado(true);
    setErro("");
    try {
      await acao();
    } catch (error) {
      if (error instanceof ErroPdv && error.status === 409) {
        let mensagem = mensagemConflito ?? "A venda ou a disponibilidade mudou. Confira os dados antes de tentar novamente.";
        if (venda) {
          const atual = await solicitarPdv<VendaDetalhe>(filialId, "/" + venda.id).catch(() => null);
          if (atual) {
            setVenda(atual);
            setAgora(Date.now());
            if (atual.estado !== "EM_ANDAMENTO" || (atual.expiraEm && Date.parse(atual.expiraEm) <= Date.now())) {
              setModal(null);
              mensagem = atual.estado === "EXPIRADA" || (atual.expiraEm && Date.parse(atual.expiraEm) <= Date.now())
                ? "O prazo da reserva encerrou. Inicie um novo atendimento."
                : "O atendimento já foi encerrado.";
            } else if (atual.versao !== venda.versao) {
              setEscolha(null);
              setModal(null);
              mensagem = "O carrinho foi atualizado. Confira os itens antes de tentar novamente.";
            } else if (modal === "item" && escolha) {
              const produtoId = escolha.produto.id;
              const saldos = await consultarLista<Saldo>(filialId, { tipo: "saldos", produtoId }).catch(() => null);
              if (saldos) {
                const localId = escolha.item || saldos.some(saldo => saldo.localId === escolha.localId) ? escolha.localId : "";
                const revisada = await selecionarLocal({ ...escolha, saldos }, localId).catch(() => null);
                if (revisada) {
                  setEscolha(revisada);
                  mensagem = "O saldo ou as unidades disponíveis mudaram. Revise a seleção.";
                }
              }
            }
          }
        }
        setErro(mensagem);
      } else if (error instanceof ErroPdv && [401, 403].includes(error.status)) {
        setErro("Sua sessão ou o acesso à filial não está disponível.");
      } else if (error instanceof ErroPdv && error.status === 400) {
        setErro("Confira os dados informados antes de tentar novamente.");
      } else {
        setErro(error instanceof Error && error.message === erroOperacaoPendente ? erroOperacaoPendente : erroPadrao);
      }
    } finally {
      pendente.current = false;
      setOcupado(false);
    }
  }

  async function comando(path: string, method: string, dados: Record<string, unknown> = {}) {
    const versaoEsperada = venda?.versao;
    const assinatura = assinaturaComando(path, method, versaoEsperada, dados);
    const anterior = comandoIncerto;
    if (anterior && anterior.assinatura !== assinatura) {
      throw new Error(erroOperacaoPendente);
    }
    const chave = anterior?.chave ?? crypto.randomUUID();
    setComandoIncerto({ assinatura, chave, removendoCliente: path.endsWith("/cliente") && dados.documento === null });
    try {
      const resultado = await solicitarPdv<Resultado>(filialId, path, method === "DELETE"
        ? { method, headers: { "Idempotency-Key": chave, "X-Versao-Esperada": String(versaoEsperada) } }
        : { method, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...dados, versaoEsperada, chaveIdempotencia: chave }) });
      return resultado;
    } catch (error) {
      if (error instanceof ErroPdv && error.status < 500) setComandoIncerto(null);
      throw error;
    }
  }

  async function aplicar(resultado: Resultado) {
    const atual = await solicitarPdv<VendaDetalhe>(filialId, "/" + resultado.venda.id);
    setVenda(atual);
    setAgora(Date.now());
    setComandoIncerto(null);
  }

  function recarregarCaixas() {
    setCaixa("");
    setCaixas(null);
    setErroCaixas(false);
    revisarCaixas(valor => valor + 1);
  }

  function reiniciar() {
    setCheckout(false);
    cadastroInformado.current = null;
    setComandoIncerto(null);
    setVenda(null);
    setCaixa("");
    setModal(null);
    setBusca("");
    setResultados(null);
    setEscolha(null);
    setLocais({});
    setUnidadesConhecidas({});
    setProdutosConhecidos({});
    recarregarCaixas();
  }

  async function carregarEscolha(produto: Produto, item?: ItemVenda, leitura?: Unidade) {
    const saldos = await consultarLista<Saldo>(filialId, { tipo: "saldos", produtoId: produto.id });
    setLocais(anteriores => ({ ...anteriores, ...Object.fromEntries(saldos.map(saldo => [saldo.localId, saldo.local])) }));
    setProdutosConhecidos(anteriores => ({ ...anteriores, [produto.id]: produto }));
    const localId = item?.localId ?? leitura?.localAtualId ?? (saldos.length === 1 ? saldos[0].localId : "");
    if (!item && (!saldos.length || (leitura && !saldos.some(saldo => saldo.localId === localId)))) {
      throw new ErroPdv(409);
    }
    const inicial = { produto, item, leitura, saldos, localId, quantidade: String(item?.quantidade ?? 1),
      unidades: [], selecionadas: item?.unidadesIds ?? [] };
    setEscolha(await selecionarLocal(inicial, localId));
    setModal("item");
  }

  async function selecionarLocal(base: Escolha, localId: string) {
    const { produto, leitura, item } = base;
    const unidades = localId && produto.controleEstoque === "UNIDADES"
      ? (await consultarLista<Unidade>(filialId, { tipo: "unidades", produtoId: produto.id, localId }))
        .filter(unidade => unidade.localAtualId === localId && (!leitura || leitura.id === unidade.id))
      : [];
    setUnidadesConhecidas(anteriores => ({ ...anteriores, ...peloId(unidades) }));
    return { ...base, localId, unidades, selecionadas: item?.unidadesIds ?? [] };
  }

  function buscar() {
    const termo = busca.trim();
    if (!termo || !editavel) return;
    void executar(async () => {
      setResultados(null);
      const codigo = await consultarLista<Produto>(filialId, { tipo: "codigo", termo });
      if (codigo.length === 1) return carregarEscolha(codigo[0]);
      if (!codigo.length && /^\d{15}$/.test(termo)) {
        const unidades = await consultarLista<Unidade>(filialId, { tipo: "imei", termo }).catch(error => {
          if (error instanceof ErroPdv && error.status === 400) return [];
          throw error;
        });
        if (unidades.length === 1) {
          const produto = await consultar<Produto>(filialId, { tipo: "produto", produtoId: unidades[0].produtoId });
          return carregarEscolha(produto, undefined, unidades[0]);
        }
      }
      setResultados(codigo.length ? codigo : await consultarLista<Produto>(filialId, { tipo: "nome", termo }));
    });
  }

  function confirmarItem(escolha: Escolha) {
    if (!venda || (!editavel && !comandoIncerto)) return;
    const individual = escolha.produto.controleEstoque === "UNIDADES";
    const quantidade = individual ? escolha.selecionadas.length : Number(escolha.quantidade);
    const disponivel = (escolha.saldos.find(saldo => saldo.localId === escolha.localId)?.disponivel ?? 0) + (escolha.item?.quantidade ?? 0);
    if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 2147483647 || quantidade > disponivel) {
      setErro(erroQuantidade);
      return;
    }
    void executar(async () => {
      const dados = { quantidade, ...(individual ? { unidadesIds: escolha.selecionadas } : {}) };
      const path = "/" + venda.id + "/itens";
      const resultado = escolha.item
        ? await comando(path + "/" + escolha.item.id, "PATCH", dados)
        : await comando(path, "POST", { ...dados, produtoId: escolha.produto.id, localId: escolha.localId });
      await aplicar(resultado);
      setEscolha(null);
      setBusca("");
      setResultados(null);
      setModal(escolha.item ? null : "busca");
      notify({ type: "success", title: escolha.item ? "Item atualizado" : "Item reservado" });
    });
  }

  function abrirModal(tipo: Modal) {
    setErro("");
    setModal(tipo);
    if (tipo === "cliente") {
      setDocumento(venda?.cliente ? cadastroInformado.current?.documento ?? "" : clienteSelecionado?.documento ?? "");
      setNome(venda?.cliente?.nome ?? cadastroInformado.current?.nome ?? clienteSelecionado?.nome ?? "");
      setTelefone(venda?.cliente ? cadastroInformado.current?.telefone ?? "" : "");
    }
  }

  function fecharModal() {
    if (pendente.current || comandoIncerto) return;
    setErro("");
    setModal(modal === "item" && !escolha?.item ? "busca" : null);
  }

  if (retomada === "carregando") return <LoadingState message="Consultando carrinho…" />;
  if (retomada === "negada") return <Card className="space-y-3 p-5">
    <p role="alert">Carrinho indisponível para este usuário ou atendimento encerrado.</p>
    <a className="text-interactive underline" href={`/app/vendas/${carrinho}?filialId=${filialId}`}>Consultar venda</a>
  </Card>;
  const mensagem = erro && <p id="pdv-erro" role="alert" className="rounded-control bg-danger/10 p-3 text-sm text-danger">{erro}</p>;
  return <section className="min-w-0 space-y-5 pb-8">
    <header>
      <PageTitle>Ponto de venda</PageTitle>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Lance produtos e acompanhe as reservas da venda.</p>
    </header>
    {!modal && mensagem}
    {clientesHabilitados && clienteSelecionado && !venda?.cliente && (
      <p className="rounded-control border border-line bg-surface p-3 text-sm" role="status">
        <span className="font-semibold">Cliente selecionado: {clienteSelecionado.nome || clienteSelecionado.documento}</span>
        <span className="block text-muted">Vínculo pendente de confirmação.</span>
      </p>
    )}
    {administrador && <div className="flex justify-end"><Button variant="secondary" disabled={financeiroProtegido || ocupado || !!comandoIncerto} onClick={() => setFila(true)}><ShieldCheck size={16} aria-hidden="true" />Aprovações de descontos e acréscimos</Button></div>}
    <div className="space-y-5" hidden={checkout || venda?.estado === "CONCLUIDA"} inert={financeiroProtegido || undefined}>
    {!venda ? <Card className="space-y-4 p-5">
      <div><h2 ref={tituloCaixas} tabIndex={-1} className="font-semibold">Selecionar caixa</h2><p className="text-sm text-muted">{[filialNome, vendedor].filter(Boolean).join(" · ")}</p></div>
      {erroCaixas ? <><p role="alert" className="text-sm text-danger">Não foi possível consultar os caixas da filial.</p>
        <Button variant="secondary" onClick={recarregarCaixas}>Tentar novamente</Button></>
        : !caixas ? <LoadingState message="Consultando caixas abertos…" />
          : !caixas.length ? <><EmptyState title="Nenhum caixa aberto" description="Solicite a abertura de um caixa na filial." />
            <Button variant="secondary" onClick={recarregarCaixas}>Atualizar caixas</Button></>
            : <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
              event.preventDefault();
              if (!caixa) return;
              void executar(async () => { await aplicar(await comando("", "POST", { caixaId: caixa })); }, "O caixa não está disponível. Atualize a lista de caixas.");
            }}>
              <label className={campo}>Caixa aberto<select className={selectClass} value={caixa}
                disabled={ocupado || !!comandoIncerto} onChange={event => setCaixa(event.target.value)}>
                <option value="">Selecione um caixa</option>
                {caixas.map(item => <option key={item.id} value={item.id}>{rotuloCaixa(item.id)} · {formatarDataCaixa(new Date(item.abertaEm))}</option>)}
              </select></label>
              <Button type="submit" loading={ocupado} disabled={!caixa}>Iniciar atendimento</Button>
              <Button variant="secondary" disabled={ocupado || !!comandoIncerto} onClick={recarregarCaixas}>Atualizar caixas</Button>
            </form>}
    </Card> : <>
      <Card className="flex flex-wrap items-center gap-3 p-4 text-sm">
        <strong>{rotuloCaixa(venda.caixaId)}</strong><span>{venda.vendedor?.nome ?? vendedor}</span>{filialNome && <span>{filialNome}</span>}
        {restante === 0 ? <Badge tone="warning">Prazo encerrado</Badge> : <VendaSituacao estado={venda.estado} />}
      </Card>
      <Card className={`grid items-center gap-4 p-4 sm:p-5 xl:sticky xl:top-2 xl:z-10 ${clientesHabilitados ? "xl:grid-cols-[minmax(0,1fr)_minmax(15rem,auto)_minmax(15rem,.8fr)]" : "xl:grid-cols-2"}`}>
        {clientesHabilitados && <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold">Cliente</h2>
            <p className="text-sm text-muted">{venda.cliente ? [venda.cliente.nome, venda.cliente.cpf ?? venda.cliente.cnpj].filter(Boolean).join(" · ") : "Cliente não identificado"}</p></div>
          <Button variant="secondary" disabled={!editavel || ocupado || !!comandoIncerto} onClick={() => abrirModal("cliente")}>{venda.cliente ? "Revisar cliente" : clienteSelecionado ? "Vincular cliente selecionado" : "Identificar cliente"}</Button>
        </div>}
        <div className="rounded-control bg-surface-secondary p-3 text-sm">
          <div className="flex items-center justify-between gap-3 font-semibold"><span className="flex items-center gap-2"><Clock size={16} />
            {restante === 0 ? "Prazo da reserva encerrado" : venda.itens.length && editavel ? "Reserva ativa" : "Sem reserva ativa"}</span>
            {restante !== null && editavel && <span role="timer" className={restante <= 60 ? "text-warning tabular-nums" : "tabular-nums"}>
              {String(Math.floor(restante / 60)).padStart(2, "0")}:{String(restante % 60).padStart(2, "0")}
            </span>}
          </div>
          {expiraEm && <p className="text-xs text-muted">Prazo até {formatarDataCaixa(new Date(expiraEm))}</p>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 xl:border-l xl:border-line xl:pl-4">
          <div><p className="font-semibold">Total da venda</p><p className="text-sm text-muted">{venda.itens.reduce((total, item) => total + item.quantidade, 0)} itens</p></div>
          <strong className="text-xl tabular-nums">{formatarSaldo(venda.comercial?.totalLiquido ?? venda.subtotal)}</strong>
        </div>
      </Card>
      <div className="flex flex-wrap justify-between gap-3">
        <Button disabled={!editavel || ocupado || !!comandoIncerto} onClick={() => abrirModal("busca")}><Plus size={16} />Lançar produto</Button>
        {["EM_ANDAMENTO", "AGUARDANDO_APROVACAO_DESCONTO"].includes(venda.estado) ? <Button variant="secondary" disabled={ocupado || financeiroProtegido || !!comandoIncerto} onClick={() => abrirModal("cancelar")}>Cancelar atendimento</Button>
          : <Button variant="secondary" disabled={ocupado} onClick={reiniciar}>Novo atendimento</Button>}
      </div>
      <Card className="min-w-0">
        <h2 className="flex items-center gap-2 p-4 font-semibold"><ShoppingCart size={18} /> Carrinho</h2>
        {venda.itens.some(item => item.origem === "ORCAMENTO") &&
          <p className="px-4 pb-4 text-sm text-muted">Para alterar os itens do orçamento, cancele o atendimento e revise a proposta.</p>}
        {!venda.itens.length ? <EmptyState title="Carrinho vazio" description="Lance um produto para reservar estoque." /> :
          <Table aria-label="Carrinho"><TableHeader><TableRow>
            <TableHead>Produto</TableHead><TableHead>Local</TableHead><TableHead mobileFullWidth>Unidade física</TableHead>
            <TableHead>Qtd.</TableHead><TableHead>Preço unitário</TableHead><TableHead>Total do item</TableHead>
            <TableHead>Reserva</TableHead><TableHead mobileRole="actions">Ações</TableHead>
          </TableRow></TableHeader><TableBody>{venda.itens.map(item => {
            const caminhoItem = `/${venda.id}/itens/${item.id}`;
            const remocaoPendente = comandoIncerto?.assinatura === assinaturaComando(caminhoItem, "DELETE", venda.versao);
            const editar = {
              label: "Editar", disabled: !editavel || ocupado || !!comandoIncerto,
              onAction: () => void executar(() => carregarEscolha({
                id: item.produtoId, nome: item.nomeProduto, controleEstoque: item.controleEstoque,
                precoVenda: item.precoUnitario, codigoBarras: produtosConhecidos[item.produtoId]?.codigoBarras ?? null,
              }, item)),
            };
            const remover = {
              label: "Remover", destructive: true, loading: ocupado, disabled: !editavel && !comandoIncerto,
              onAction: () => void executar(async () => {
                await aplicar(await comando(caminhoItem, "DELETE"));
                notify({ type: "success", title: "Item removido e reserva liberada" });
              }),
            };
            return <TableRow key={item.id}>
              <TableCell>{item.nomeProduto}
                {item.origem && <span className="block text-xs text-muted">{item.origem === "ORCAMENTO" ? "Do orçamento" : "Adicional"}</span>}
                {produtosConhecidos[item.produtoId]?.codigoBarras &&
                <span className="block text-xs text-muted">{produtosConhecidos[item.produtoId].codigoBarras}</span>}</TableCell>
              <TableCell>{locais[item.localId] ?? item.localDescricao ?? "Local de estoque"}</TableCell>
              <TableCell>{item.unidadesIds.map((id, indice) => unidadesConhecidas[id]?.imeis.join(", ") || "Unidade " + (indice + 1)).join(" · ") || "—"}</TableCell>
              <TableCell>{item.quantidade}</TableCell><TableCell>{formatarSaldo(item.precoUnitario)}</TableCell>
              <TableCell>{moeda(item.precoUnitario, item.quantidade)}</TableCell>
              <TableCell>{restante === 0 ? "Prazo encerrado" : item.reservas.some(reserva => reserva.estado === "ATIVA") ? "Ativa" : "Encerrada"}</TableCell>
              <TableCell>{item.origem === "ORCAMENTO" ? <span className="text-sm text-muted">Item protegido</span> :
                <RecordActions record={item.nomeProduto} actions={remocaoPendente ? [remover, editar] : [editar, remover]} />}</TableCell>
            </TableRow>;
          })}</TableBody></Table>}
      </Card>
    </>}
    </div>
    {!venda && historico}
    {venda && <PdvFinanceiro clientesHabilitados={clientesHabilitados} key={venda.id} venda={venda} filialId={filialId} filialNome={filialNome} empresaNome={empresaNome} vendedor={venda.vendedor?.nome ?? vendedor}
      checkout={checkout} onCheckout={setCheckout} onVenda={setVenda}
      onProtegido={setFinanceiroProtegido} bloqueado={ocupado || !!comandoIncerto}
      onNovo={() => { setCheckout(false); cadastroInformado.current = null; reiniciar(); }} />}
    {fila && <PdvAprovacoes filialId={filialId} onClose={() => setFila(false)} />}
    <Dialog open={!!modal} onOpenChange={aberto => { if (!aberto) fecharModal(); }}>
      <DialogContent className="sm:max-w-xl" onCloseAutoFocus={event => {
        if (tituloCaixas.current) {
          event.preventDefault();
          tituloCaixas.current.focus();
        }
      }}>
        <div className="min-h-0 min-w-0 overflow-y-auto p-5">
        <DialogTitle className="pr-8">{modal === "item" ? "Selecionar estoque" : modal === "cliente" ? "Identificar cliente" : modal === "cancelar" ? "Cancelar atendimento?" : "Lançar produto"}</DialogTitle>
        <DialogDescription>{modal === "cancelar" ? "O cancelamento encerra a venda e libera os itens reservados."
          : modal === "item" ? "Confirme a origem e a quantidade ou as unidades."
          : modal === "cliente" ? "Identificar o cliente é opcional. Se desejar, informe CPF ou CNPJ."
          : "Busque por nome, código de barras ou IMEI."}</DialogDescription>
        <div className="space-y-4 pt-3">
        {mensagem}
        {modal === "busca" && <>
          <form className="flex gap-2" onSubmit={event => { event.preventDefault(); buscar(); }}>
            <Input ref={buscaInput} aria-label="Buscar produto" placeholder="Nome, código de barras ou IMEI" value={busca}
              onChange={event => setBusca(event.target.value)} maxLength={120} disabled={ocupado} />
            <Button type="submit" loading={ocupado} disabled={!busca.trim()}><Search size={16} />Buscar</Button>
          </form>
          {resultados && (resultados.length ? <ul aria-label="Produtos encontrados" className="divide-y divide-line rounded-card border border-line">
            {resultados.map(produto => {
              const preco = produto.precoVenda ? formatarSaldo(produto.precoVenda) : "Preço indisponível";
              const actions = <RecordActions record={produto.nome} actions={[
                { label: "Selecionar", disabled: ocupado, onAction: () => void executar(() => carregarEscolha(produto)) },
              ]} />;
              return <li key={produto.id} className="px-4 xl:grid xl:grid-cols-[1fr_auto] xl:items-center xl:gap-3 xl:py-3">
                <ResponsiveRecordContent title={produto.nome} titleLabel="Produto" fields={[{ label: "Preço", value: preco }]}
                  actions={actions} desktop={<><div><strong>{produto.nome}</strong><p className="text-sm text-muted">{preco}</p></div>{actions}</>} />
              </li>;
            })}
          </ul> : <EmptyState title="Produto não encontrado ou indisponível" description="Confira a busca e tente novamente." />)}
        </>}
        {modal === "item" && escolha && <form className="space-y-4" onSubmit={event => { event.preventDefault(); confirmarItem(escolha); }}>
          <p className="font-semibold">{escolha.produto.nome}</p>
          <label className={campo}>Local de estoque
            <select className={selectClass} value={escolha.localId} disabled={ocupado || !!escolha.item || !!escolha.leitura || !!comandoIncerto}
              onChange={event => { const localId = event.target.value; void executar(async () => setEscolha(await selecionarLocal(escolha, localId))); }}>
              <option value="">Selecione o local</option>
              {escolha.item && !escolha.saldos.some(saldo => saldo.localId === escolha.localId) &&
                <option value={escolha.localId}>{locais[escolha.localId] ?? "Local do item"}</option>}
              {escolha.saldos.map(saldo => <option key={saldo.localId} value={saldo.localId}>{saldo.local} · {saldo.disponivel} disponível(is)</option>)}
            </select>
          </label>
          {escolha.produto.controleEstoque === "UNIDADES" ? escolha.localId && <fieldset disabled={ocupado || !!comandoIncerto} className="space-y-2"
            aria-describedby={erro === erroQuantidade ? "pdv-erro" : undefined}>
            <legend className="text-sm font-semibold">Unidades físicas</legend>
            {!escolha.unidades.length && !escolha.item?.unidadesIds.length && <p className="text-sm text-muted">Nenhuma unidade disponível neste local.</p>}
            {[...new Set([...(escolha.item?.unidadesIds ?? []), ...escolha.unidades.map(unidade => unidade.id)])].map((id, indice) =>
              <label key={id} className="flex min-h-11 items-center gap-3 border-b border-line py-2 text-sm">
                <input type="checkbox" checked={escolha.selecionadas.includes(id)} onChange={event => setEscolha({
                  ...escolha, selecionadas: event.target.checked ? [...escolha.selecionadas, id] : escolha.selecionadas.filter(atual => atual !== id),
                })} />{unidadesConhecidas[id]?.imeis.join(", ") || "Unidade " + (indice + 1)}
              </label>)}
          </fieldset> : <label className={campo}>Quantidade<Input type="number" min={1} step={1} value={escolha.quantidade}
            aria-invalid={erro === erroQuantidade} aria-describedby={erro === erroQuantidade ? "pdv-erro" : undefined}
            disabled={ocupado || !!comandoIncerto} onChange={event => setEscolha({ ...escolha, quantidade: event.target.value })} /></label>}
          <Button type="submit" disabled={(!editavel && !comandoIncerto) || !escolha.localId} loading={ocupado}>{escolha.item ? "Salvar alteração" : "Reservar item"}</Button>
        </form>}
        {clientesHabilitados && modal === "cliente" && venda && <form className="space-y-4" onSubmit={event => {
          event.preventDefault();
          const valor = documento.trim();
          if ((!editavel && !comandoIncerto) || !documentoClienteValido(valor)) { setErro("Informe um CPF ou CNPJ válido."); return; }
          void executar(async () => {
            await aplicar(await comando("/" + venda.id + "/cliente", "PUT", { documento: valor, ...(nome.trim() ? { nome: nome.trim() } : {}), ...(telefone ? { telefone } : {}) }));
            cadastroInformado.current = { documento: valor, nome, telefone };
            setClienteSelecionado(undefined);
            setModal(null);
            notify({ type: "success", title: "Cliente identificado" });
          });
        }}>
          <label className={campo}>CPF ou CNPJ<Input value={documento} onChange={event => setDocumento(event.target.value)} maxLength={32} autoComplete="off" autoCapitalize="characters" spellCheck={false} disabled={ocupado || !!comandoIncerto}
            aria-invalid={erro === "Informe um CPF ou CNPJ válido."} aria-describedby={erro === "Informe um CPF ou CNPJ válido." ? "pdv-erro" : undefined} /></label>
          <label className={campo}>Nome ou razão social (opcional)<Input value={nome} onChange={event => setNome(event.target.value)} maxLength={120} disabled={ocupado || !!comandoIncerto} /></label>
          <label className={campo}>Telefone (opcional)<MaskedInput mask="phone" value={telefone} onChange={setTelefone} disabled={ocupado || !!comandoIncerto} /></label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={(!editavel && !comandoIncerto) || comandoIncerto?.removendoCliente} loading={ocupado}>Vincular cliente</Button>
            {venda.cliente && <Button type="button" variant="secondary" disabled={ocupado || (!editavel && !comandoIncerto) || (!!comandoIncerto && !comandoIncerto.removendoCliente)} onClick={() => void executar(async () => {
              await aplicar(await comando("/" + venda.id + "/cliente", "PUT", { documento: null }));
              cadastroInformado.current = null;
              setModal(null);
              notify({ type: "success", title: "Identificação removida da venda" });
            })}>Remover identificação</Button>}
          </div>
        </form>}
        {modal === "cancelar" && venda && <div className="space-y-3">
          <p className="text-sm">{rotuloCaixa(venda.caixaId)} · {venda.itens.length} linhas no carrinho</p>
          <ul className="max-h-40 list-disc space-y-1 overflow-auto pl-5 text-sm">{venda.itens.map(item => <li key={item.id}>{item.quantidade} × {item.nomeProduto}</li>)}</ul>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={ocupado || !!comandoIncerto} onClick={fecharModal}>Voltar ao atendimento</Button>
            <Button variant="destructive" loading={ocupado} disabled={financeiroProtegido || (!["EM_ANDAMENTO", "AGUARDANDO_APROVACAO_DESCONTO"].includes(venda.estado) && !comandoIncerto)} onClick={() => void executar(async () => {
              const resultado = await comando("/" + venda.id + "/cancelamento", "POST");
              if (resultado.venda.estado !== "CANCELADA") throw new Error(erroPadrao);
              reiniciar();
              notify({ type: "success", title: "Atendimento cancelado", message: "As reservas foram liberadas." });
            })}>Confirmar cancelamento</Button>
          </div>
        </div>}
        </div>
        </div>
      </DialogContent>
    </Dialog>
  </section>;
}
