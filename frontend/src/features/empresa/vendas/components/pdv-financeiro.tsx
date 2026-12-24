"use client";

import { useEffect, useRef, useState } from "react";
import { VendaDocumentoDialog } from "./venda-documento-screen";
import { ArrowLeft, ArrowRight, Banknote, Check, CreditCard, QrCode, RefreshCw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RecordActions } from "@/components/ui/record-actions";
import { ResponsiveRecordContent } from "@/components/ui/record-card";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogFooter } from "@/components/ui/dialog";
import { formatarSaldo, meiosPagamento, rotuloCaixa, type MeioPagamento } from "@/features/empresa/caixas/model/caixa";
import { centavos, decimal, comporRecebimentos, pagamentosHttp, type Recebimento } from "../model/recebimento";
import { ErroPdv, solicitarPdv, type Resultado, type VendaDetalhe } from "../services/pdv-http";

import { selectPdv, selectPdvInterativo } from "./select-pdv";
const campo = "grid min-w-0 gap-1.5 text-sm font-medium";
type Comando = { path: string; method: string; body: Record<string, unknown> };
type Confirmacao = { comercial: { totalLiquido: string }; dinheiroRecebido: string; troco: string };

export function PdvFinanceiro({ venda, filialId, filialNome = "Filial ativa", empresaNome = "Nome da empresa indisponível", vendedor, checkout, onCheckout, onVenda, onNovo, bloqueado, onProtegido, clientesHabilitados }: {
  clientesHabilitados: boolean;
  venda: VendaDetalhe; filialId: string; filialNome?: string; empresaNome?: string; vendedor: string; checkout: boolean;
  onCheckout: (valor: boolean) => void; onVenda: (venda: VendaDetalhe) => void; onNovo: () => void;
  bloqueado: boolean;
  onProtegido: (valor: boolean) => void;
}) {
  const [documentoAberto, setDocumentoAberto] = useState(false);
  const [pagamentos, setPagamentos] = useState<Recebimento[]>([]);
  const [meio, setMeio] = useState<MeioPagamento>("PIX");
  const [valor, setValor] = useState("");
  const [parcelas, setParcelas] = useState("1");
  const [confirmado, setConfirmado] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [incerto, setIncerto] = useState<Comando | null>(null);
  const [revisao, setRevisao] = useState(false);
  const [ajusteAberto, setAjusteAberto] = useState(false);
  const [tipo, setTipo] = useState("DESCONTO");
  const [modalidade, setModalidade] = useState("PERCENTUAL");
  const [ajusteValor, setAjusteValor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [sucesso, setSucesso] = useState<Confirmacao | null>(null);
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const lock = useRef(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  const pagamentoBotao = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (checkout || sucesso) titulo.current?.focus();
    else pagamentoBotao.current?.focus();
  }, [checkout, sucesso]);
  useEffect(() => { onProtegido(ocupado || !!incerto); }, [ocupado, incerto, onProtegido]);
  const comercial = venda.comercial;
  const total = comercial?.totalLiquido ?? venda.subtotal;
  const saldo = comporRecebimentos(total, pagamentos);
  const expirou = !!venda.expiraEm && Date.parse(venda.expiraEm) <= agora;
  const autorizado = comercial?.elegivelComercialmente === true;
  const impedimento = expirou ? "A reserva expirou. Revise o atendimento e concilie pagamentos externos."
    : !venda.itens.length ? "O carrinho está vazio."
    : venda.estado !== "EM_ANDAMENTO" ? "A venda aguarda aprovação ou já foi encerrada."
    : !autorizado ? "O ajuste comercial precisa de revisão ou aprovação." : "";
  const protegido = ocupado || !!incerto;
  const dinheiro = (n: bigint) => formatarSaldo(decimal(n));
  const ajusteNumero = /^(0|[1-9]\d{0,27})([.,]\d{1,2})?$/.test(ajusteValor) ? centavos(ajusteValor) : null;
  const base = centavos(venda.subtotal);
  const previaValida = ajusteNumero !== null && ajusteNumero <= (modalidade === "PERCENTUAL" ? BigInt(10000) : base);
  const impacto = previaValida ? modalidade === "PERCENTUAL" ? (base * ajusteNumero + BigInt(5000)) / BigInt(10000) : ajusteNumero : BigInt(0);
  const totalPrevisto = tipo === "DESCONTO" ? base - impacto : base + impacto;

  async function atualizar() {
    const atual = await solicitarPdv<VendaDetalhe>(filialId, "/" + venda.id);
    onVenda(atual);
    return atual;
  }
  async function enviar(cmd: Comando) {
    if (lock.current) return;
    lock.current = true; setOcupado(true); setErro(""); setIncerto(cmd);
    try {
      const resposta = await solicitarPdv<Resultado & { carrinho?: Confirmacao }>(filialId, cmd.path, {
        method: cmd.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(cmd.body),
      });
      if (cmd.path.endsWith("/conclusao")) {
        if (resposta.venda.estado !== "CONCLUIDA" || !resposta.carrinho?.comercial) throw new Error("Resultado incompleto");
        setSucesso(resposta.carrinho); setRevisao(false);
      } else {
        await atualizar();
        setAjusteAberto(false);
      }
      setIncerto(null);
    } catch (e) {
      if (e instanceof ErroPdv && e.status < 500) {
        setIncerto(null);
        if (e.status === 409) await atualizar().catch(() => null);
        setErro(e.status === 403 ? "Seu perfil não permite esta operação."
          : e.status === 409 ? "Estado, versão, caixa, reserva ou condição comercial mudou. Revise a venda. Pagamentos externos exigem conciliação manual."
          : "Confira os dados antes de tentar novamente.");
      } else {
        setRevisao(false); setAjusteAberto(false);
        setErro("Resposta não confirmada. Preserve os recebimentos e confirme o resultado antes de cobrar novamente.");
      }
    } finally { lock.current = false; setOcupado(false); }
  }
  function executar(sufixo: string, method: string, body: Record<string, unknown>) {
    void enviar({ path: "/" + venda.id + sufixo, method, body: { ...body, versaoEsperada: venda.versao, chaveIdempotencia: crypto.randomUUID() } });
  }
  function incluir() {
    if (!/^(0|[1-9]\d{0,8})([.,]\d{1,2})?$/.test(valor) || centavos(valor) <= BigInt(0)) return setErro("Informe um valor positivo com até duas casas decimais.");
    if (pagamentos.length >= 50) return setErro("O limite é de 50 recebimentos.");
    if (meio !== "DINHEIRO" && !confirmado) return setErro("Confirme manualmente o recebimento externo.");
    if (meio === "CARTAO_CREDITO" && (!/^\d+$/.test(parcelas) || Number(parcelas) < 1 || Number(parcelas) > 99)) return setErro("Informe de 1 a 99 parcelas inteiras.");
    const proximo = [...pagamentos, { meio, valor: decimal(centavos(valor)), ...(meio === "CARTAO_CREDITO" ? { parcelas: Number(parcelas) } : {}) }];
    const calculo = comporRecebimentos(total, proximo);
    if (calculo.erro) return setErro(calculo.erro);
    setPagamentos(proximo); setValor(""); setConfirmado(false); setErro("");
  }
  function resumo(final = false) {
    return <dl className="space-y-3 text-sm">
      <Linha nome="Subtotal dos produtos" valor={venda.subtotal} />
      <Linha nome="Desconto" valor={comercial?.ajuste?.tipo === "DESCONTO" ? comercial.valorMonetario : "0.00"} />
      <Linha nome="Acréscimo" valor={comercial?.ajuste?.tipo === "ACRESCIMO" ? comercial.valorMonetario : "0.00"} />
      <Linha nome="Total líquido" valor={final && sucesso ? sucesso.comercial.totalLiquido : total} destaque />
      <div className="flex justify-between gap-3"><dt>Total informado</dt><dd>{dinheiro(saldo.informado)}</dd></div>
      <div className="flex justify-between gap-3"><dt>Restante</dt><dd className="font-semibold">{dinheiro(saldo.restante)}</dd></div>
      <Linha nome="Recebido em dinheiro" valor={final && sucesso ? sucesso.dinheiroRecebido : decimal(saldo.dinheiro)} />
      {!final && <Linha nome="Dinheiro aplicado (estimativa)" valor={decimal(saldo.eletronico > centavos(total) ? BigInt(0) : saldo.dinheiro - saldo.troco)} />}
      {(final || saldo.dinheiro > BigInt(0)) && <Linha nome={final ? "Troco confirmado" : "Troco estimado"} valor={final && sucesso ? sucesso.troco : decimal(saldo.troco)} />}
    </dl>;
  }
  const estadoAprovacao = comercial?.estadoAprovacao;
  const temAprovacao = !!comercial?.exigeAprovacao || ["PENDENTE", "APROVADA", "REJEITADA", "INVALIDADA"].includes(estadoAprovacao ?? "");
  const comercialCard = <Card className="min-w-0 space-y-4 p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">Ajuste comercial</h2><p className="mt-1 text-sm text-muted">Uma condição para toda a venda</p></div>
      <Button size="sm" variant="secondary" disabled={protegido || bloqueado || expirou} onClick={() => {
        setTipo(comercial?.ajuste?.tipo ?? "DESCONTO"); setModalidade(comercial?.ajuste?.modalidade ?? "PERCENTUAL"); setAjusteValor(comercial?.ajuste?.valor ?? ""); setAjusteAberto(true);
      }}><SlidersHorizontal size={14} aria-hidden="true" />{comercial?.ajuste ? "Revisar ajuste" : "Aplicar ajuste"}</Button></div>
    {comercial?.ajuste ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-subtle p-3">
      <span className="text-sm font-medium">{comercial.ajuste.tipo === "DESCONTO" ? "Desconto" : "Acréscimo"} · {comercial.ajuste.modalidade === "PERCENTUAL" ? comercial.ajuste.valor.replace(".", ",") + "%" : formatarSaldo(comercial.valorMonetario)}</span>
      <Button variant="ghost" size="sm" disabled={protegido || bloqueado || expirou} onClick={() => executar("/ajuste-comercial", "PUT", { tipo: "SEM_AJUSTE" })}>Remover ajuste</Button>
    </div> : <p className="text-sm text-muted">Sem desconto ou acréscimo.</p>}
    {temAprovacao && <div className="space-y-3 border-t border-line pt-4">
      <Badge tone={estadoAprovacao === "APROVADA" ? "success" : "warning"}>{["PENDENTE", "APROVADA", "REJEITADA", "INVALIDADA"].includes(estadoAprovacao ?? "") ? `Aprovação: ${estadoAprovacao?.toLowerCase()}` : "Exige aprovação administrativa"}</Badge>
      <p className="text-sm text-muted">{estadoAprovacao === "PENDENTE" ? "Itens bloqueados durante a espera. A reserva mantém o prazo original."
        : estadoAprovacao === "APROVADA" ? "Válida somente para os itens, valores e política desta fotografia."
        : estadoAprovacao === "REJEITADA" ? "Condição rejeitada. Revise o ajuste ou envie nova solicitação."
        : estadoAprovacao === "INVALIDADA" ? "A fotografia perdeu a validade. Solicite uma nova decisão."
        : comercial?.divergenciaPrecoOrcamento ? "Um preço do orçamento diferia do catálogo na conversão. Todo ajuste adicional exige aprovação."
        : `A condição excede o limite de ${comercial?.limite}%.`}</p>
      {!autorizado && venda.estado === "EM_ANDAMENTO" && <><label className={campo}>Justificativa da solicitação<textarea className={selectPdv} maxLength={500} value={motivo} disabled={protegido} onChange={e => setMotivo(e.target.value)} /></label>
        <Button variant="secondary" disabled={protegido || bloqueado || expirou || !motivo.trim()} onClick={() => executar("/aprovacoes", "POST", { justificativa: motivo.trim() })}>Solicitar aprovação</Button></>}
      <Button variant="secondary" disabled={protegido || bloqueado} onClick={() => { setOcupado(true); void atualizar().catch(() => setErro("Não foi possível atualizar a venda.")).finally(() => setOcupado(false)); }}><RefreshCw size={14} />Consultar situação</Button>
    </div>}
  </Card>;

  const comprovante = <>
    <Button variant="secondary" onClick={() => setDocumentoAberto(true)}>Comprovante da venda</Button>
    {documentoAberto && <VendaDocumentoDialog clientesHabilitados={clientesHabilitados} vendaId={venda.id} filialId={filialId} filialNome={filialNome} empresaNome={empresaNome} onClose={() => setDocumentoAberto(false)} />}
  </>;
  if (sucesso) return <Card className="mx-auto max-w-2xl space-y-5 p-6" role="status">
    <h1 tabIndex={-1} ref={titulo} className="text-2xl font-semibold">Venda concluída</h1>
    <p className="text-sm">Venda …{venda.id.slice(-8)} · {rotuloCaixa(venda.caixaId)} · {vendedor}</p>{resumo(true)}
    <ul className="divide-y divide-line">{pagamentos.map((p, i) => <li className="py-3 text-sm" key={i}>{meiosPagamento[p.meio]} · {formatarSaldo(p.valor)}{p.parcelas ? ` · ${p.parcelas} parcelas` : ""}</li>)}</ul>
    <div className="flex flex-wrap gap-3">
      <Button onClick={onNovo}>Novo atendimento</Button>
      {comprovante}
    </div>
  </Card>;
  if (venda.estado === "CONCLUIDA") return <Card className="space-y-4 p-6">
    <h1 className="text-2xl font-semibold">Venda já concluída</h1>
    <p className="text-sm">A consulta confirmou que este atendimento foi concluído. Confira os recebimentos externos antes de seguir.</p>
    <div className="flex flex-wrap gap-3">
      {comprovante}
      <Button onClick={onNovo}>Novo atendimento</Button>
    </div>
  </Card>;
  return <section aria-label={checkout ? "Etapa de checkout" : "Condição e pagamento"} className="min-w-0 space-y-5">
    {erro && <p id="recebimento-erro" role="alert" className="rounded-control bg-danger/10 p-3 text-sm text-danger">{erro}</p>}
    {incerto && <Card className="space-y-3 p-4"><p className="text-sm">Operação sem resultado confirmado. A repetição conserva a chave, a versão e os dados enviados.</p>
      <Button loading={ocupado} onClick={() => void enviar(incerto)}>Confirmar resultado da operação</Button></Card>}
    {checkout ? <>
      <div className="flex flex-wrap items-center justify-between gap-3"><Button variant="secondary" disabled={protegido || bloqueado} onClick={() => onCheckout(false)}><ArrowLeft size={16} />Voltar ao carrinho</Button>
        <Badge tone={expirou ? "warning" : "success"}>{expirou ? "Reserva expirada" : "Reserva no prazo original"}</Badge></div>
      <header><h1 className="text-2xl font-semibold" tabIndex={-1} ref={titulo}>Concluir atendimento</h1>
        <p className="mt-2 text-sm text-muted">{rotuloCaixa(venda.caixaId)} · {venda.cliente?.nome ?? venda.cliente?.cpf ?? venda.cliente?.cnpj ?? "Cliente não identificado"} · {vendedor}</p></header>
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(20rem,1fr)]">
        <div className="min-w-0 space-y-5"><Card className="min-w-0 space-y-5 p-5">
          <div><h2 className="font-semibold">Compor recebimentos</h2><p className="mt-1 text-sm text-muted">Registre somente o que foi recebido. PIX e cartões têm confirmação manual.</p></div>
          <fieldset disabled={protegido || bloqueado} className="min-w-0 space-y-4">
            <legend className="sr-only">Novo recebimento</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{Object.entries(meiosPagamento).map(([key, label]) => {
              const Icon = key === "DINHEIRO" ? Banknote : key === "PIX" ? QrCode : CreditCard;
              return <Button key={key} variant={meio === key ? "primary" : "secondary"} className="min-h-14 flex-col gap-1 px-2 text-xs" aria-pressed={meio === key} onClick={() => { setMeio(key as MeioPagamento); setConfirmado(false); }}><Icon size={18} aria-hidden="true" />{label}</Button>;
            })}</div>
            <div className="grid min-w-0 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <label className={campo}>{meio === "DINHEIRO" ? "Valor recebido" : "Valor do lançamento"}<Input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)}
                aria-invalid={erro.startsWith("Informe um valor")} aria-describedby={erro ? "recebimento-erro" : undefined} /></label>
              <Button variant="secondary" onClick={() => setValor(decimal(saldo.restante))}>Usar restante</Button>
            </div>
            {meio === "CARTAO_CREDITO" && <label className={campo}>Parcelas (informativo)<Input inputMode="numeric" value={parcelas} onChange={e => setParcelas(e.target.value)}
              aria-invalid={erro.startsWith("Informe de 1")} aria-describedby={erro ? "recebimento-erro" : undefined} /></label>}
            {meio !== "DINHEIRO" && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmado} onChange={e => setConfirmado(e.target.checked)}
              aria-invalid={erro.startsWith("Confirme manualmente")} aria-describedby={erro ? "recebimento-erro" : undefined} />Confirmo o recebimento realizado externamente</label>}
            <Button disabled={!valor} onClick={incluir}>Incluir recebimento</Button>
          </fieldset>
          <ol aria-label="Composição de pagamentos" className="divide-y divide-line rounded-card border border-line">{pagamentos.map((p, i) => {
            const title = `${i + 1}. ${meiosPagamento[p.meio]}`;
            const valor = formatarSaldo(p.valor);
            const recebimento = p.parcelas ? `${p.parcelas} parcelas · aproximadamente ${dinheiro(centavos(p.valor) / BigInt(p.parcelas))} por parcela`
              : p.meio === "DINHEIRO" ? "Valor recebido em espécie" : "Recebimento confirmado manualmente";
            const remover = () => setPagamentos(pagamentos.filter((_, n) => n !== i));
            const actions = <RecordActions record={`recebimento ${i + 1} (${meiosPagamento[p.meio]})`} actions={[
              {
                label: "Revisar", disabled: protegido || bloqueado,
                onAction: () => {
                  setMeio(p.meio); setValor(p.valor); setParcelas(String(p.parcelas ?? 1)); setConfirmado(p.meio !== "DINHEIRO"); remover();
                },
              },
              { label: "Remover", ariaLabel: `Remover recebimento ${i + 1}`, disabled: protegido || bloqueado, destructive: true, onAction: remover },
            ]} />;
            return <li key={i} className="min-w-0 px-4 text-sm xl:grid xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center xl:gap-3 xl:py-4">
              <ResponsiveRecordContent title={title} titleLabel="Recebimento" fields={[
                { label: "Valor", value: valor }, { label: "Recebimento", value: recebimento, fullWidth: true },
              ]} actions={actions} desktop={<><div className="min-w-0">
                <p className="font-semibold">{title} <span className="ml-2 tabular-nums">{valor}</span></p>
                <p className="mt-1 text-xs text-muted">{recebimento}</p>
              </div>{actions}</>} />
            </li>;
          })}</ol>
          {!pagamentos.length && <div className="py-5 text-center"><p className="font-medium">{centavos(total) === BigInt(0) ? "Total zero autorizado" : "Nenhum recebimento informado"}</p><p className="mt-2 text-sm text-muted">Combine meios ou receba o total em um único lançamento.</p></div>}
          {!!pagamentos.length && <p className="text-xs text-muted">Remover um lançamento não estorna um recebimento externo.</p>}
        </Card><Card className="min-w-0 p-5"><h2 className="font-semibold">Produtos da venda</h2><ul className="divide-y divide-line">{venda.itens.map(i => <li key={i.id} className="flex justify-between gap-3 py-3 text-sm"><span className="min-w-0 break-words">{i.quantidade} × {i.nomeProduto}</span><strong className="shrink-0">{dinheiro(centavos(i.precoUnitario) * BigInt(i.quantidade))}</strong></li>)}</ul></Card></div>
        <div className="min-w-0 space-y-5">{comercialCard}<Card className="space-y-4 p-5"><h2 className="font-semibold">Conferência financeira</h2>{resumo()}
          {(impedimento || saldo.erro) && <p role="status" className="text-sm text-warning">{impedimento || saldo.erro}</p>}
          <div className="space-y-3 border-t border-line pt-4"><Button className="w-full" size="lg" disabled={protegido || bloqueado || !!impedimento || !!saldo.erro || saldo.restante > BigInt(0)} onClick={() => setRevisao(true)}><Check size={17} />Revisar e concluir · {formatarSaldo(total)}</Button></div>
        </Card></div>
      </div>
    </> : <div className="grid min-w-0 gap-5 xl:grid-cols-2">{comercialCard}<Card className="flex min-w-0 flex-wrap items-center justify-between gap-4 p-5">
      <div><p className="text-sm text-muted">Fechamento da venda</p><p className="mt-1 text-2xl font-semibold tabular-nums">{formatarSaldo(total)}</p></div>
      <div className="flex flex-wrap items-center gap-3"><span className="text-sm text-muted">{pagamentos.length} recebimento(s) · Restante {dinheiro(saldo.restante)}</span>
      <Button ref={pagamentoBotao} disabled={protegido || bloqueado || !venda.itens.length || expirou} onClick={() => onCheckout(true)}>Ir para pagamento<ArrowRight size={16} /></Button></div></Card></div>}
    <Dialog open={ajusteAberto} onOpenChange={open => { if (!protegido) setAjusteAberto(open); }}><DialogContent onEscapeKeyDown={e => { if (protegido) e.preventDefault(); }} onInteractOutside={e => { if (protegido) e.preventDefault(); }}>
      <DialogHeader><DialogTitle>Ajuste comercial da venda</DialogTitle><DialogDescription>O ajuste substitui a condição anterior e invalida a aprovação associada.</DialogDescription></DialogHeader>
      <DialogBody className="space-y-4"><fieldset className="min-w-0 space-y-4" disabled={protegido}>
        <label className={campo}>Tipo<select className={selectPdvInterativo} value={tipo} onChange={e => setTipo(e.target.value)}><option value="DESCONTO">Desconto</option><option value="ACRESCIMO">Acréscimo</option></select></label>
        <label className={campo}>Modalidade<select className={selectPdvInterativo} value={modalidade} onChange={e => setModalidade(e.target.value)}><option value="PERCENTUAL">Percentual (%)</option><option value="FIXO">Valor monetário (R$)</option></select></label>
        <label className={campo}>Valor do ajuste<Input inputMode="decimal" value={ajusteValor} onChange={e => setAjusteValor(e.target.value)}
          aria-invalid={erro.startsWith("Informe um valor não negativo")} aria-describedby={erro ? "ajuste-erro" : undefined} /></label>
      </fieldset><dl className="space-y-3">
        <Linha nome="Subtotal original" valor={venda.subtotal} />
        {previaValida && <><Linha nome="Impacto estimado do ajuste" valor={decimal(impacto)} /><Linha nome="Total previsto" valor={decimal(totalPrevisto)} destaque /></>}
      </dl><p className="text-xs text-muted">Prévia estimada. O cálculo e a autorização dependem da resposta do servidor.</p>
      {erro && <p id="ajuste-erro" role="alert" className="text-sm text-danger">{erro}</p>}</DialogBody>
      <DialogFooter><Button variant="secondary" disabled={protegido} onClick={() => setAjusteAberto(false)}>Voltar</Button>
        <Button disabled={protegido} onClick={() => {
          if (!/^(0|[1-9]\d{0,27})([.,]\d{1,2})?$/.test(ajusteValor)) return setErro("Informe um valor não negativo com até duas casas decimais.");
          executar("/ajuste-comercial", "PUT", { tipo, modalidade, valor: decimal(centavos(ajusteValor)) });
        }}>Aplicar ajuste</Button></DialogFooter>
    </DialogContent></Dialog>
    <Dialog open={revisao} onOpenChange={open => { if (!protegido) setRevisao(open); }}><DialogContent onEscapeKeyDown={e => { if (protegido) e.preventDefault(); }} onInteractOutside={e => { if (protegido) e.preventDefault(); }}>
      <DialogHeader><DialogTitle>Confirmar conclusão?</DialogTitle><DialogDescription>{rotuloCaixa(venda.caixaId)} · {vendedor}</DialogDescription></DialogHeader>
      <DialogBody className="space-y-4">{resumo()}<p className="text-sm">Confira os recebimentos externos antes de confirmar.</p>{erro && <p role="alert" className="text-sm text-danger">{erro}</p>}</DialogBody>
      <DialogFooter><Button variant="secondary" disabled={protegido} onClick={() => setRevisao(false)}>Revisar</Button><Button loading={ocupado} disabled={protegido || bloqueado || !!impedimento || !!saldo.erro || saldo.restante > BigInt(0)} onClick={() => executar("/conclusao", "POST", { pagamentos: pagamentosHttp(pagamentos) })}>Confirmar venda</Button></DialogFooter>
    </DialogContent></Dialog>
  </section>;
}

function Linha({ nome, valor, destaque = false }: { nome: string; valor: string; destaque?: boolean }) {
  return <div className={`flex justify-between gap-3 ${destaque ? "border-t border-line pt-3 text-lg font-semibold" : ""}`}><dt>{nome}</dt><dd className="shrink-0 tabular-nums">{formatarSaldo(valor)}</dd></div>;
}
