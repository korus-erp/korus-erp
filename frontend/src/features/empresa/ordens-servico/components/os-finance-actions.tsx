"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Textarea } from "@/components/ui/textarea";
import { formatarMoedaBRL, moedaParaDecimal } from "@/lib/moeda";
import { gerarUuid } from "@/lib/uuid";
import { rotuloCaixa } from "../../caixas/model/caixa";
import { formatarData, taxaDiagnosticoAtiva, type Detalhe } from "../model/os";
import { meioPagamentoTexto, type Pagamento } from "../model/documentos";
import type { CaixaAberto } from "../model/operacao";
import { OperationForm, selectClass, type PrepararOperacao } from "./os-operation-form";

type FormProps = { disabled: boolean; preparar: PrepararOperacao };
const novoEvento = () => ({ confirmada: true as const, chaveIdempotencia: gerarUuid() });

export function OsTaxaDiagnostico({ data, administrador, disabled, preparar }: FormProps & { data: Detalhe; administrador: boolean }) {
  const [valor, setValor] = useState("");
  const [cliente, setCliente] = useState("");
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState("");
  const antesAvaliacao = data.situacao === "RECEBIDA";
  const taxa = taxaDiagnosticoAtiva(data.eventosFinanceiros);
  const ativa = !!taxa && taxa !== "0.00";
  if ((!antesAvaliacao && !taxa) || data.retornoGarantia?.decisao?.resultado === "COBERTA") return null;

  return <Card className="space-y-4 p-4 sm:p-5">
    <h2 className="text-lg font-semibold">Taxa de diagnóstico</h2>
    <p>{ativa ? `Valor autorizado atualmente: ${formatarMoedaBRL(taxa)}.` : "Nenhuma taxa autorizada está ativa."}</p>
    {antesAvaliacao && <OperationForm disabled={disabled} action="Registrar consentimento" onReview={() => {
      const valorExato = moedaParaDecimal(valor);
      if (valorExato.estado !== "valido" || valorExato.decimal === "0.00") { setErro("Informe o valor exato da taxa."); return; }
      setErro("");
      preparar({ tipo: "financeiro/eventos", input: { ...novoEvento(), tipo: "CONSENTIR_DIAGNOSTICO", valor: valorExato.decimal, clienteIdentificacao: cliente, textoApresentado: texto } },
        "Registrar consentimento", "Confirme que o cliente autorizou expressamente este valor antes da avaliação. A taxa só pode ser cobrada na recusa.", `${cliente} · ${formatarMoedaBRL(valorExato.decimal)}`, () => { setValor(""); setTexto(""); });
    }}>
      <label className="block text-sm font-medium">Valor exato autorizado<MoneyInput required value={valor} onChange={setValor} /></label>
      <label className="block text-sm font-medium">Cliente que autorizou<Input required maxLength={200} value={cliente} onChange={event => setCliente(event.target.value)} /></label>
      <label className="block text-sm font-medium">Texto apresentado ao cliente<Textarea required maxLength={2000} value={texto} onChange={event => setTexto(event.target.value)} /></label>
      {erro && <p role="alert">{erro}</p>}
    </OperationForm>}
    {antesAvaliacao && ativa && <Button variant="secondary" disabled={disabled} onClick={() => preparar({ tipo: "financeiro/eventos", input: { ...novoEvento(), tipo: "REVOGAR_DIAGNOSTICO" } }, "Revogar consentimento", "Confirme que o cliente retirou a autorização antes do início da avaliação.")}>Revogar consentimento</Button>}
    {administrador && ativa && <OsAjusteFinanceiro disabled={disabled} preparar={preparar} tipo="REDUZIR_DIAGNOSTICO" />}
  </Card>;
}

export function OsAjusteFinanceiro({ disabled, preparar, tipo, numeroVersao }: FormProps & {
  tipo: "REDUZIR_DIAGNOSTICO" | "AJUSTAR_VALOR_SERVICO" | "DEFINIR_SERVICO_NA_RECUSA";
  numeroVersao?: number;
}) {
  const [valor, setValor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const diagnostico = tipo === "REDUZIR_DIAGNOSTICO";
  const titulo = diagnostico ? "Reduzir ou dispensar taxa" : tipo === "DEFINIR_SERVICO_NA_RECUSA" ? "Discriminar valor devido na recusa" : "Reduzir valor do serviço";
  return <OperationForm disabled={disabled} action={titulo} onReview={() => {
    const result = moedaParaDecimal(valor);
    if (result.estado !== "valido") { setErro("Informe o novo valor devido. Use zero para dispensar o valor."); return; }
    if (tipo === "AJUSTAR_VALOR_SERVICO" && numeroVersao === undefined) return;
    setErro("");
    const base = { ...novoEvento(), motivo, valor: result.decimal };
    preparar({ tipo: "financeiro/eventos", input: tipo === "AJUSTAR_VALOR_SERVICO" ? { ...base, tipo, numeroVersao: numeroVersao! } : { ...base, tipo } }, titulo,
      "Confirme o valor devido e a justificativa. Eventuais valores a devolver serão registrados como pendência até a devolução efetiva.",
      `${formatarMoedaBRL(result.decimal)} · ${motivo}`, () => { setValor(""); setMotivo(""); });
  }}>
    <label className="block text-sm font-medium">{diagnostico ? "Novo valor da taxa" : "Novo valor devido pelo serviço"}<MoneyInput required value={valor} onChange={setValor} /></label>
    <label className="block text-sm font-medium">Justificativa do ajuste<Textarea required maxLength={500} value={motivo} onChange={event => setMotivo(event.target.value)} /></label>
    {erro && <p role="alert">{erro}</p>}
  </OperationForm>;
}

export function OsCompensacao({ disabled, preparar, pagamentos, caixas, encerrada, podeDevolver }: FormProps & {
  pagamentos: Pagamento[]; caixas: CaixaAberto[]; encerrada: boolean; podeDevolver: boolean;
}) {
  const [pagamentoId, setPagamento] = useState("");
  const [operacao, setOperacao] = useState<"RETIFICAR_PAGAMENTO" | "DEVOLVER_PAGAMENTO">("RETIFICAR_PAGAMENTO");
  const [caixaId, setCaixa] = useState("");
  const [valor, setValor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [confirmaSaldoPendente, setConfirmaSaldo] = useState(false);
  const [erro, setErro] = useState("");
  const devolucao = operacao === "DEVOLVER_PAGAMENTO";
  const selecionado = pagamentos.find(pagamento => pagamento.id === pagamentoId);

  return <OperationForm disabled={disabled} action="Revisar compensação" onReview={() => {
    const result = moedaParaDecimal(valor);
    if (!selecionado?.id || result.estado !== "valido" || result.decimal === "0.00" || (devolucao && (!podeDevolver || !caixas.some(caixa => caixa.id === caixaId)))) {
      setErro("Selecione o recebimento original e informe um valor positivo. Para devolver, selecione o caixa da saída."); return;
    }
    setErro("");
    const base = { ...novoEvento(), pagamentoId: selecionado.id, valor: result.decimal, motivo };
    preparar({ tipo: "financeiro/eventos", input: devolucao ? { ...base, tipo: "DEVOLVER_PAGAMENTO", caixaId } : { ...base, tipo: "RETIFICAR_PAGAMENTO", confirmaSaldoPendente } },
      devolucao ? "Confirmar devolução efetiva" : "Confirmar retificação de recebimento",
      devolucao ? "Confirme que a devolução ocorreu no meio original. Para PIX ou cartão, conclua a transação pelo banco ou operadora antes de confirmar." : "Confirme que o recebimento original foi registrado por engano. A retificação corrige o saldo da OS e preserva o registro original.",
      `Recebimento de ${formatarData(selecionado.ocorridoEm)} · ${meioPagamentoTexto[selecionado.meio]} · ${formatarMoedaBRL(result.decimal)} · ${devolucao ? rotuloCaixa(caixaId) : selecionado.caixaId ? rotuloCaixa(selecionado.caixaId) : "Caixa original"} · ${motivo}`,
      () => { setValor(""); setMotivo(""); setConfirmaSaldo(false); });
  }}>
    <label className="block text-sm font-medium">Tipo de compensação<select className={selectClass} value={operacao} onChange={event => setOperacao(event.target.value as typeof operacao)}><option value="RETIFICAR_PAGAMENTO">Retificar recebimento registrado por engano</option><option value="DEVOLVER_PAGAMENTO" disabled={!podeDevolver}>Registrar devolução efetiva ao cliente</option></select></label>
    <label className="block text-sm font-medium">Recebimento original<select required className={selectClass} value={pagamentoId} onChange={event => setPagamento(event.target.value)}><option value="">Selecione o recebimento</option>{pagamentos.map(p => p.id && <option key={p.id} value={p.id}>{formatarData(p.ocorridoEm)} · {meioPagamentoTexto[p.meio]} · {formatarMoedaBRL(p.valor)}</option>)}</select></label>
    {devolucao && <label className="block text-sm font-medium">Caixa da devolução<select required className={selectClass} value={caixaId} onChange={event => setCaixa(event.target.value)}><option value="">Selecione um caixa aberto</option>{caixas.map(caixa => <option value={caixa.id} key={caixa.id}>{rotuloCaixa(caixa.id)} · {formatarData(caixa.abertaEm)}</option>)}</select></label>}
    <label className="block text-sm font-medium">Valor da compensação<MoneyInput required value={valor} onChange={setValor} /></label>
    <label className="block text-sm font-medium">Motivo da compensação<Textarea required maxLength={500} value={motivo} onChange={event => setMotivo(event.target.value)} /></label>
    {!devolucao && encerrada && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmaSaldoPendente} onChange={event => setConfirmaSaldo(event.target.checked)} />Aceito que a retificação deixe saldo pendente na OS encerrada</label>}
    {erro && <p role="alert">{erro}</p>}
  </OperationForm>;
}
