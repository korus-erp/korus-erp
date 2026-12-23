"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { VendaSituacao } from "./venda-situacao";
import { ResponsiveRecordContent } from "@/components/ui/record-card";
import { PageTitle } from "@/components/ui/page-title";
import { LoadingState, ErrorState, EmptyState } from "@/components/ui/states";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { formatarSaldo, rotuloCaixa, meiosPagamento } from "@/features/empresa/caixas/model/caixa";
import { solicitarPdv } from "../services/pdv-http";
import { chavePosVendaPendente, lerPosVendaPendente } from "../services/pos-venda-pendente";
import { acoesVenda, rotuloVenda, dataVenda, type DetalheVenda, type EventoVenda, type OperacaoPos, type Pagina } from "../model/historico";
import { centavos, decimal } from "../model/recebimento";
import type { ModoPos } from "../model/pos-venda";
import { PosVendaDialog } from "./pos-venda-dialog";
import { VendaDocumentoDialog } from "./venda-documento-screen";
import { PosVendaHistorico } from "./pos-venda-historico";

const link = "inline-flex min-h-11 items-center rounded-control px-3 text-sm font-semibold text-interactive underline focus-visible:outline-2 focus-visible:outline-interactive";
function Dado({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0 break-words"><dt className="text-xs text-muted">{label}</dt><dd className="mt-1 text-sm">{children}</dd></div>;
}
function Valor({ label, valor, destaque = false }: { label: string; valor: string; destaque?: boolean }) {
  return <div className={destaque ? "flex items-baseline justify-between gap-3 py-3 text-base font-semibold" : "flex items-baseline justify-between gap-3 py-2 text-sm"}>
    <dt className="min-w-0 break-words">{label}</dt><dd className="shrink-0 text-right font-semibold tabular-nums">{valor}</dd>
  </div>;
}
export function VendaDetalheScreen({ vendaId, filialId, filialNome, empresaNome = "Nome da empresa indisponível", administrador, returnHref, usuarioId, clientesHabilitados }: { clientesHabilitados: boolean; vendaId: string; filialId: string; filialNome: string; empresaNome?: string; administrador: boolean; returnHref?: string; usuarioId: string }) {
  const [venda, setVenda] = useState<DetalheVenda | null>(null);
  const [erro, setErro] = useState(false);
  const [revisao, setRevisao] = useState(0);
  const [historico, setHistorico] = useState<Pagina<EventoVenda> | null>(null);
  const [erroHistorico, setErroHistorico] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [modal, setModal] = useState<{ modo: ModoPos; origem?: OperacaoPos } | null>(null);
  const [documento, setDocumento] = useState<{ operacaoId?: string } | null>(null);
  const [sucesso, setSucesso] = useState("");
  const [pendente, setPendente] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    solicitarPdv<DetalheVenda>(filialId, "/" + vendaId, { signal: controller.signal }).then(dados => { if (!controller.signal.aborted) { setVenda(dados); setPendente(!!lerPosVendaPendente(chavePosVendaPendente(usuarioId, filialId, vendaId))); } }).catch(() => { if (!controller.signal.aborted) setErro(true); });
    return () => controller.abort();
  }, [vendaId, filialId, usuarioId, revisao]);
  useEffect(() => {
    const controller = new AbortController();
    solicitarPdv<Pagina<EventoVenda>>(filialId, `/${vendaId}/historico?pagina=${pagina}&limite=20`, { signal: controller.signal }).then(dados => { if (!controller.signal.aborted) setHistorico(dados); }).catch(() => { if (!controller.signal.aborted) setErroHistorico(true); });
    return () => controller.abort();
  }, [vendaId, filialId, pagina, revisao]);
  const atualizar = () => { setVenda(null); setErro(false); setHistorico(null); setErroHistorico(false); setRevisao(v => v + 1); };
  const mudarPagina = (proxima: number) => { setHistorico(null); setErroHistorico(false); setPagina(proxima); };
  const fecharPosVenda = () => {
    setPendente(!!lerPosVendaPendente(chavePosVendaPendente(usuarioId, filialId, vendaId)));
    setModal(null);
  };
  const finalizada = !!venda?.concluidaEm;
  const devolvivel = !pendente && finalizada && ["CONCLUIDA", "DEVOLVIDA_PARCIAL"].includes(venda?.estado ?? "");
  return <section className="min-w-0 space-y-5 pb-8">
    <header><PageTitle>{rotuloVenda(vendaId)}</PageTitle><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Consulte os registros originais e acompanhe o pós-venda da filial {filialNome}.</p></header>
    {sucesso && <p role="status" className="rounded-control bg-success-soft p-3 text-sm text-success">{sucesso}</p>}
    {pendente && venda && administrador && <Card className="space-y-3 p-4"><p className="text-sm">Há uma operação de pós-venda sem resultado confirmado nesta sessão. Recupere o resultado antes de iniciar outra operação.</p><Button onClick={() => setModal({ modo: "cancelar" })}>Recuperar operação pendente</Button></Card>}
    <Card className="space-y-3 p-4"><h2 className="text-lg font-semibold">Ações</h2><div className="flex flex-wrap gap-3"><Link className={link} href={returnHref ?? `/app/vendas?filialId=${filialId}`}>Voltar ao histórico</Link><Button variant="secondary" disabled={!venda} onClick={atualizar}>Atualizar detalhe</Button>
      {finalizada && <Button variant="secondary" onClick={() => setDocumento({})}>Comprovante da venda</Button>}
      {administrador && venda && <><Button variant="secondary" disabled={!devolvivel} onClick={() => setModal({ modo: "parcial" })}>Devolução parcial</Button><Button variant="secondary" disabled={!devolvivel} onClick={() => setModal({ modo: "integral" })}>Devolução integral</Button><Button variant="destructive" disabled={pendente || !finalizada || venda.estado !== "CONCLUIDA"} onClick={() => setModal({ modo: "cancelar" })}>Cancelar venda</Button></>}
      </div>
      {!!venda?.posVenda?.length && <div className="flex flex-wrap gap-3 border-t border-line pt-3" aria-label="Comprovantes das operações" role="group">
        {venda.posVenda.map((op, index) => <Button key={op.id} variant="secondary" onClick={() => setDocumento({ operacaoId: op.id })}>
          {op.acao === "CANCELAR_CONCLUIDA" ? "Comprovante de cancelamento" : "Comprovante de devolução"} {index + 1}
        </Button>)}
      </div>}
    </Card>
    {erro ? <Card><ErrorState onRetry={atualizar} title="Venda indisponível nesta filial" description="Confira seu acesso e a filial selecionada." /></Card> : !venda ? <LoadingState message="Consultando venda…" /> : <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-5">
        <Card className="space-y-4 p-5"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">Identificação</h2><VendaSituacao estado={venda.estado} /></div>
          <dl className="grid grid-cols-2 gap-4"><Dado label="Data de criação">{dataVenda(venda.criadaEm)}</Dado><Dado label="Conclusão">{venda.concluidaEm ? dataVenda(venda.concluidaEm) : "Não concluída"}</Dado><Dado label="Filial">{filialNome}</Dado><Dado label="Vendedor">{venda.vendedor?.nome ?? "Nome indisponível"}</Dado>{clientesHabilitados && <><Dado label="Cliente">{venda.cliente?.nome ?? (venda.cliente ? "Cliente identificado" : "Cliente não identificado")}</Dado><Dado label="CPF/CNPJ">{venda.cliente?.cpf ?? venda.cliente?.cnpj ?? "Não informado"}</Dado></>}<Dado label="Caixa original"><Link className="text-interactive underline" href={`/app/caixas?filialId=${filialId}`}>{rotuloCaixa(venda.caixaId)}</Link></Dado></dl>
        </Card>
        <Card className="min-w-0">
          <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-4">
            <h2 className="text-lg font-semibold">Itens da venda</h2>
            <p className="text-sm text-muted">Preços e quantidades originais</p>
          </header>{!venda.itens.length ? <EmptyState title="Sem itens registrados" description="" /> : <Table aria-label="Itens originais da venda" className="min-w-0"><TableHeader><TableRow><TableHead>Produto</TableHead><TableHead>Local de origem</TableHead><TableHead className="text-right">Qtd.</TableHead><TableHead className="text-right">Unitário</TableHead><TableHead className="text-right">Ajuste rateado</TableHead><TableHead className="text-right">Total líquido</TableHead><TableHead className="text-right">Devolvido</TableHead><TableHead mobileFullWidth>Unidades vendidas</TableHead>{administrador && <TableHead>Custo histórico unitário</TableHead>}</TableRow></TableHeader><TableBody>{venda.itens.map(item => {
          const rateio = venda.rateios?.find(r => r.itemId === item.id);
          const custo = (item as typeof item & { precoCusto?: string | null }).precoCusto;
          const devolucoes = venda.posVenda?.filter(op => op.acao === "DEVOLVER_VENDA")
            .flatMap(op => op.itens.filter(linha => linha.itemVendaId === item.id)) ?? [];
          const pendentes = devolucoes.reduce((total, linha) => total + linha.pendente, 0);
          const inspecoes = devolucoes.flatMap(linha => linha.inspecoes);
          const aptas = inspecoes.filter(inspecao => inspecao.resultado === "APTO_REVENDA")
            .reduce((total, inspecao) => total + inspecao.quantidade, 0);
          const inaptas = inspecoes.filter(inspecao => inspecao.resultado === "NAO_APTO_REVENDA")
            .reduce((total, inspecao) => total + inspecao.quantidade, 0);
          return <TableRow key={item.id}><TableCell className="font-medium [overflow-wrap:anywhere]">{item.nomeProduto}</TableCell><TableCell>{item.localDescricao ?? "Local indisponível"}</TableCell><TableCell className="text-right tabular-nums">{item.quantidade}</TableCell><TableCell className="text-right tabular-nums">{formatarSaldo(item.precoUnitario)}</TableCell><TableCell className="text-right tabular-nums">{rateio ? formatarSaldo(rateio.ajusteRateado) : "Não consolidado"}</TableCell><TableCell className="text-right font-semibold tabular-nums">{rateio ? formatarSaldo(rateio.liquido) : formatarSaldo(decimal(centavos(item.precoUnitario) * BigInt(item.quantidade)))}</TableCell><TableCell className="text-right tabular-nums">
            <span>{rateio ? `${rateio.devolvida} de ${item.quantidade}` : "—"}</span>
            <div className="text-xs text-muted">
              {aptas > 0 && <p>{aptas} apta(s)</p>}
              {inaptas > 0 && <p>{inaptas} inapta(s)</p>}
              {pendentes > 0 && <p>{pendentes} pendente(s)</p>}
            </div>
          </TableCell><TableCell>{item.unidadesIds.length ? item.unidadesIds.map((id, i) => `Unidade ${i + 1} · …${id.slice(-8)}`).join("; ") : "Por quantidade"}</TableCell>{administrador && <TableCell>{custo ? formatarSaldo(custo) : "Não informado"}</TableCell>}</TableRow>;
        })}</TableBody></Table>}</Card>
        <Card><h2 className="border-b border-line p-4 text-lg font-semibold">Linha do tempo operacional</h2>{erroHistorico ? <div role="alert"><p>Não foi possível consultar o histórico.</p><Button onClick={atualizar}>Tentar novamente</Button></div> : !historico ? <LoadingState spinnerOnly message="Consultando histórico…" /> : <>
          <ol className="divide-y divide-line xl:mx-5 xl:my-4 xl:divide-y-0 xl:border-l xl:border-line">{historico.itens.map(evento => {
            const ficha = { title: acoesVenda[evento.acao] ?? "Atualização da venda", fields: [{ label: "Data e hora", value: dataVenda(evento.ocorridoEm) }, { label: "Responsável", value: evento.atorUsuarioId ? evento.atorNome ?? "Responsável indisponível" : "Sistema" }, { label: "Versão", value: evento.versao }, ...(evento.posVenda ? [{ label: "Estorno", value: formatarSaldo(evento.posVenda.total) }] : [])] };
            return <li className="px-4" key={evento.versao}>
              <ResponsiveRecordContent {...ficha} desktop={<div className="relative pb-4">
                <span aria-hidden="true" className="absolute -left-[21px] top-1.5 size-2.5 rounded-full bg-primary" />
                <h3 className="text-sm font-semibold">{ficha.title}</h3>
                <p className="mt-1 text-xs leading-5 text-muted">{ficha.fields[0].value} · {ficha.fields[1].value} · Versão {evento.versao}</p>
                {evento.posVenda && <p className="text-xs text-muted">Estorno: {formatarSaldo(evento.posVenda.total)}</p>}
              </div>} />
            </li>;
          })}</ol>
          <nav aria-label="Paginação do histórico" className="flex flex-wrap items-center gap-3 border-t border-line p-4"><Button variant="secondary" disabled={pagina <= 1} onClick={() => mudarPagina(pagina - 1)}>Eventos anteriores</Button><span className="text-sm">Página {pagina} de {Math.max(1, Math.ceil(historico.total / historico.limite))}</span><Button variant="secondary" disabled={pagina * historico.limite >= historico.total} onClick={() => mudarPagina(pagina + 1)}>Próximos eventos</Button></nav>
        </>}</Card>
        {!!venda.posVenda?.length && <PosVendaHistorico venda={venda} onInspecionar={administrador && !pendente ? origem => setModal({ modo: "inspecionar", origem }) : undefined} />}
      </div>
      <aside className="min-w-0 space-y-5">
        <Card className="space-y-3 border-l-4 border-l-primary p-5"><p className="text-sm text-muted">Total original</p><strong className="text-3xl tabular-nums">{formatarSaldo(venda.comercial?.totalLiquido ?? venda.subtotal)}</strong><div><VendaSituacao estado={venda.estado} /></div></Card>
        <Card className="min-w-0">
          <h2 className="p-4 text-lg font-semibold">Valores e pagamentos</h2>
          <dl className="divide-y divide-line px-4 text-sm">
            <Valor label="Subtotal histórico" valor={formatarSaldo(venda.subtotal)} />
            <Valor label={venda.comercial?.ajuste?.tipo === "ACRESCIMO" ? "Acréscimo" : "Desconto aprovado/aplicado"}
              valor={formatarSaldo(venda.comercial?.valorMonetario ?? "0.00")} />
            <Valor label="Total da venda" valor={formatarSaldo(venda.comercial?.totalLiquido ?? venda.subtotal)} destaque />
          </dl>
          <h3 className="border-t border-line px-4 pt-4 text-sm font-semibold">Pagamentos originais</h3>
          {!finalizada ? <p className="p-4 text-sm text-muted">Pagamentos ainda não consolidados.</p> : <>
            <ul className="divide-y divide-line">
              {venda.pagamentos?.map(pagamento => {
                const meio = meiosPagamento[pagamento.meio] + (pagamento.parcelas ? ` · ${pagamento.parcelas} parcelas` : "");
                const recebido = formatarSaldo(pagamento.recebido);
                const campos = [
                  { label: "Recebido", value: recebido },
                  { label: "Líquido original", value: formatarSaldo(pagamento.liquido) },
                  { label: "Estornado", value: formatarSaldo(pagamento.estornado) },
                  { label: "Remanescente", value: formatarSaldo(pagamento.remanescente) },
                ];
                return <li className="px-4" key={pagamento.id}>
                  <ResponsiveRecordContent title={meio} titleLabel="Meio de pagamento" fields={campos} desktop={
                    <div className="py-3">
                      <dl><Valor label={meio} valor={recebido} /></dl>
                      <dl className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                        {campos.slice(1).map(campo => <div key={campo.label}><dt className="inline">{campo.label}: </dt><dd className="inline tabular-nums">{campo.value}</dd></div>)}
                      </dl>
                    </div>
                  } />
                </li>;
              })}
            </ul>
            <dl className="divide-y divide-line border-t border-line px-4 py-2 text-sm">
              <Valor label="Valor recebido" valor={formatarSaldo(decimal((venda.pagamentos ?? []).reduce((total, pagamento) => total + centavos(pagamento.recebido), BigInt(0))))} />
              <Valor label="Troco" valor={venda.troco ? formatarSaldo(venda.troco) : "Não consolidado"} />
            </dl>
          </>}
        </Card>
        <Card className="space-y-3 p-5"><h2 className="text-lg font-semibold">Descontos e aprovações</h2><p className="text-sm">{venda.comercial?.ajuste ? `${venda.comercial.ajuste.tipo === "DESCONTO" ? "Desconto" : "Acréscimo"} ${venda.comercial.ajuste.modalidade === "PERCENTUAL" ? venda.comercial.ajuste.valor + "%" : formatarSaldo(venda.comercial.ajuste.valor)}` : "Sem ajuste comercial."}</p><p className="text-sm">{venda.comercial?.aprovacaoId ? "Ajuste com aprovação registrada na linha do tempo." : "Sem aprovação vinculada."}</p></Card>
      </aside>
    </div>}
    {modal && venda && <PosVendaDialog venda={venda} filialId={filialId} usuarioId={usuarioId} {...modal} onClose={fecharPosVenda} onSuccess={operacaoId => { setModal(null); if (operacaoId) setDocumento({ operacaoId }); setPendente(false); setSucesso("Operação registrada. Venda, estoque e caixa serão consultados novamente."); atualizar(); }} />}
    {documento && <VendaDocumentoDialog clientesHabilitados={clientesHabilitados} vendaId={vendaId} filialId={filialId} filialNome={filialNome} empresaNome={empresaNome} {...documento} onClose={() => setDocumento(null)} />}
  </section>;
}
