"use client";

import Link from "next/link";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { gerarUuid } from "@/lib/uuid";
import { formatarData, vigenciaGarantiaTexto, type Detalhe } from "../model/os";
import { OperationForm, selectClass, type PrepararOperacao } from "./os-operation-form";

export function OsGarantia({ data, filialId, administrador, disabled, preparar }: {
  data: Detalhe; filialId: string; administrador: boolean; disabled: boolean; preparar: PrepararOperacao;
}) {
  const [resultado, setResultado] = useState<"COBERTA" | "NEGADA">("COBERTA");
  const [diagnostico, setDiagnostico] = useState("");
  const [justificativa, setJustificativa] = useState("");
  const [servicosCobertos, setServicosCobertos] = useState("");
  const retorno = data.retornoGarantia;
  if (!retorno) return null;
  const href = (id: string) => `/app/ordens-servico/${id}?filialId=${encodeURIComponent(filialId)}`;

  return <Card className="space-y-3 p-4 sm:p-5">
    <h2 className="text-lg font-semibold">Retorno em garantia</h2>
    <p><Link className="text-interactive underline" href={href(retorno.origemId)}>Ver atendimento anterior</Link></p>
    {retorno.origemId !== retorno.raizId && <p><Link className="text-interactive underline" href={href(retorno.raizId)}>Ver primeira OS da garantia</Link></p>}
    <p>Entregante: {retorno.entregante}</p>
    <p>Vigência na solicitação: {vigenciaGarantiaTexto[retorno.vigencia]}</p>
    {retorno.titularidadeDivergente && <p>Divergência de titularidade registrada na recepção.</p>}
    {retorno.decisao ? <>
      <p>Cobertura {retorno.decisao.resultado === "COBERTA" ? "reconhecida" : "negada"} em {formatarData(retorno.decisao.decididaEm)}.</p>
      <p>Diagnóstico: {retorno.decisao.diagnostico}</p><p>Justificativa: {retorno.decisao.justificativa}</p>
      {retorno.decisao.servicosCobertos && <p>Serviços cobertos: {retorno.decisao.servicosCobertos}</p>}
    </> : <p>Aguardando análise administrativa de cobertura.</p>}
    {!retorno.decisao && administrador && data.situacao === "EM_DIAGNOSTICO" && <OperationForm disabled={disabled} action="Registrar cobertura" onReview={() => preparar({
      tipo: "garantia/decisao", input: { chaveIdempotencia: gerarUuid(), resultado, diagnostico, justificativa, ...(resultado === "COBERTA" ? { servicosCobertos } : {}) },
    }, "Registrar cobertura", resultado === "COBERTA" ? "O reparo coberto exige proposta de valor zero e aceite do cliente." : "A negativa registra a análise. Cobrança ou reparo dependem do fluxo de proposta.") }>
      <label className="block text-sm font-medium">Resultado da análise<select className={selectClass} value={resultado} onChange={e => setResultado(e.target.value as typeof resultado)}><option value="COBERTA">Cobertura reconhecida</option><option value="NEGADA">Cobertura negada</option></select></label>
      <label className="block text-sm font-medium">Diagnóstico técnico<Textarea required maxLength={2000} value={diagnostico} onChange={e => setDiagnostico(e.target.value)} /></label>
      <label className="block text-sm font-medium">Justificativa da análise<Textarea required maxLength={2000} value={justificativa} onChange={e => setJustificativa(e.target.value)} /></label>
      {resultado === "COBERTA" && <label className="block text-sm font-medium">Serviços cobertos<Textarea required maxLength={2000} value={servicosCobertos} onChange={e => setServicosCobertos(e.target.value)} /></label>}
    </OperationForm>}
  </Card>;
}
