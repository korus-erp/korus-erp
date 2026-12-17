"use client";
import { gerarUuid } from "@/lib/uuid";
import { useEffect, useId, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/ui/money-input";
import { ResponsiveRecordContent } from "@/components/ui/record-card";
import { formatarMoedaBRL, moedaParaDecimal } from "@/lib/moeda";
import { consultarPagamentos, mensagemOs } from "../services/os-http";
import { listarCaixasAbertos } from "../services/operacao-http";
import { formatarData, type Detalhe } from "../model/os";
import { meiosPagamento, meioPagamentoTexto, type MeioPagamento, type Pagamentos } from "../model/documentos";
import type { CaixaAberto } from "../model/operacao";
import { OperationForm, selectClass, type PrepararOperacao } from "./os-operation-form";

export function OsPayments({ data, filialId, disabled, revision, preparar }: { data: Detalhe; filialId: string; disabled: boolean; revision: number; preparar: PrepararOperacao }) {
  const validationId = useId();
  const [pagamentos, setPagamentos] = useState<Pagamentos | null>(null);
  const [caixas, setCaixas] = useState<CaixaAberto[] | null>(null);
  const [error, setError] = useState("");
  const [caixasError, setCaixasError] = useState("");
  const [retry, setRetry] = useState(0);
  const [caixaId, setCaixaId] = useState("");
  const [meio, setMeio] = useState<MeioPagamento>("PIX");
  const [valor, setValor] = useState("");
  const [validation, setValidation] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    consultarPagamentos(filialId, data.id, fetch, controller.signal).then(value => { if (!controller.signal.aborted) { setPagamentos(value); setError(""); } }, reason => { if (!controller.signal.aborted) { setPagamentos(null); setError(mensagemOs(reason)); } });
    listarCaixasAbertos(filialId, fetch, controller.signal).then(value => { if (!controller.signal.aborted) { setCaixas(value); setCaixasError(""); } }, reason => { if (!controller.signal.aborted) { setCaixas(null); setCaixasError(mensagemOs(reason)); } });
    return () => controller.abort();
  }, [filialId, data, revision, retry]);
  const authorized = data.propostaVigente?.situacao === "AUTORIZADA" && ["AUTORIZADA", "EM_EXECUCAO", "EM_TERCEIRO", "PRONTA_PARA_RETIRADA"].includes(data.situacao);
  const review = () => {
    const result = moedaParaDecimal(valor);
    if (!caixas?.some(c => c.id === caixaId) || result.estado !== "valido" || /^0(?:\.0+)?$/.test(result.decimal)) { setValidation("Selecione um caixa aberto e informe um valor positivo."); return; }
    setValidation("");
    preparar(
      { tipo: "pagamentos", input: { chaveIdempotencia: gerarUuid(), numeroVersao: data.propostaVigente!.numeroVersao, caixaId, meio, valor: result.decimal } },
      "Registrar recebimento",
      "Confirme que o valor foi efetivamente recebido. O servidor registrará uma única entrada no caixa selecionado. Não há estorno de pagamento disponível.",
      `${meioPagamentoTexto[meio]} · ${formatarMoedaBRL(result.decimal)} · Caixa ${caixaId}`,
      () => {
        setPagamentos(null);
        setCaixas(null);
        setValor("");
      },
    );
  };
  return <Card className="space-y-4 p-4 sm:p-5">
    <h2 className="text-lg font-semibold">Caixa e recebimentos</h2>
    {error ? <p role="alert">{error}</p> : pagamentos ? <>
      <p>Total da proposta: {pagamentos.valorTotal === null ? "Indisponível" : formatarMoedaBRL(pagamentos.valorTotal)}</p>
      <p className="font-semibold">Total efetivamente recebido: {formatarMoedaBRL(pagamentos.totalPago)}</p>
      <p>Saldo restante: {pagamentos.saldoRestante === null ? "Indisponível" : formatarMoedaBRL(pagamentos.saldoRestante)}</p>
      {pagamentos.pagamentos.length ? <ul aria-label="Histórico de recebimentos" className="divide-y divide-line rounded-card border border-line">{pagamentos.pagamentos.map((p, i) => <li key={i} className="xl:p-4"><ResponsiveRecordContent title={meioPagamentoTexto[p.meio]} fields={[{ label: "Valor recebido", value: formatarMoedaBRL(p.valor) }, { label: "Data e hora", value: formatarData(p.ocorridoEm) }, { label: "Caixa", value: <span className="break-all">{p.caixaId ?? "Não informado"}</span>, fullWidth: true }]} desktop={<><p className="font-semibold">{meioPagamentoTexto[p.meio]} · {formatarMoedaBRL(p.valor)}</p><p>{formatarData(p.ocorridoEm)}</p><p className="break-all">Caixa: {p.caixaId ?? "Não informado"}</p></>} /></li>)}</ul> : <p>Nenhum recebimento registrado.</p>}
    </> : <p role="status">Carregando recebimentos…</p>}
    {caixasError && <p role="alert">Não foi possível consultar caixas abertos. {caixasError}</p>}
    {caixas?.length === 0 && <p role="status">Nenhum caixa aberto nesta filial. O recebimento está indisponível até a abertura de um caixa.</p>}
    {!authorized ? <p>Recebimentos exigem proposta vigente autorizada e OS aberta. A recusa não autoriza cobrança de diagnóstico.</p> : <OperationForm disabled={disabled || !pagamentos || !caixas?.length || !!error || !!caixasError || pagamentos.saldoRestante === "0.00"} action="Registrar recebimento" onReview={review}>
      <p className="text-sm text-muted">Sinal e saldo podem ser registrados em caixas distintos. Selecione o caixa em cada recebimento.</p>
      <label className="block text-sm font-medium">Caixa para este recebimento<select required aria-invalid={!!validation} aria-describedby={validation ? validationId : undefined} className={selectClass} value={caixaId} onChange={e => setCaixaId(e.target.value)}><option value="">Selecione um caixa aberto</option>{caixas?.map(c => <option key={c.id} value={c.id}>{formatarData(c.abertaEm)} · {c.id}</option>)}</select></label>
      <label className="block text-sm font-medium">Meio de pagamento<select className={selectClass} value={meio} onChange={e => setMeio(e.target.value as MeioPagamento)}>{meiosPagamento.map(m => <option key={m} value={m}>{meioPagamentoTexto[m]}</option>)}</select></label>
      <label className="block text-sm font-medium">Valor recebido<MoneyInput aria-invalid={!!validation} aria-describedby={validation ? validationId : undefined} value={valor} onChange={setValor} placeholder="R$ 0,00" /></label>
      {validation && <p id={validationId} role="alert">{validation}</p>}
    </OperationForm>}
    <Button variant="secondary" disabled={disabled} onClick={() => { setPagamentos(null); setCaixas(null); setRetry(n => n + 1); }}>Atualizar caixas e recebimentos</Button>
  </Card>;
}
