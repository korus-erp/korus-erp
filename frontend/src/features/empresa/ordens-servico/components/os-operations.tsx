"use client";
import { gerarUuid } from "@/lib/uuid";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { RecordActions } from "@/components/ui/record-actions";
import { ResponsiveRecordContent } from "@/components/ui/record-card";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { executarComando } from "../services/operacao-http";
import { mensagemOs, OsRequestError } from "../services/os-http";
import { formatarData, vigenciaGarantiaTexto, type Detalhe } from "../model/os";
import type { ComandoOs } from "../model/operacao";
import { OperationForm, selectClass, type PrepararOperacao } from "./os-operation-form";
import { OsPayments } from "./os-payments";
import { OsTechnician } from "./os-technician";
import { OsParts } from "./os-parts";
import { OsGarantia } from "./os-garantia";
import { OsTaxaDiagnostico } from "./os-finance-actions";
import type { Pagamentos } from "../model/documentos";

type Prepared = { comando: ComandoOs; titulo: string; efeito: string; resumo?: string; onConfirmed?: () => void };
export function OsOperations({ data, filialId, administrador, usuarioId, onRefresh, externalDisabled = false, onLockChange }: { data: Detalhe; filialId: string; administrador: boolean; usuarioId: string; onRefresh: () => Promise<void>; externalDisabled?: boolean; onLockChange?: (locked: boolean) => void }) {
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [pending, setPending] = useState<Prepared | null>(null);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const lock = useRef(false);
  const [resultado, setResultado] = useState("");
  const [condicao, setCondicao] = useState("");
  const [prazo, setPrazo] = useState("");
  const [recebedor, setRecebedor] = useState("");
  const [saldos, setSaldos] = useState<Pagamentos | null>(null);
  const [excecao, setExcecao] = useState(false);
  const [motivoExcecao, setMotivoExcecao] = useState("");
  const [cliente, setCliente] = useState("");
  const [referencia, setReferencia] = useState("");
  const [decisao, setDecisao] = useState<"AUTORIZADA" | "RECUSADA">("AUTORIZADA");
  const tecnico = administrador || (!!usuarioId && data.tecnicoUsuarioId === usuarioId);
  const authorized = data.propostaVigente?.situacao === "AUTORIZADA";
  const disabled = busy || !!pending || blocked || externalDisabled;
  const saldoPendente = saldos?.valorADevolver !== undefined && !!saldos.saldoRestante && saldos.saldoRestante !== "0.00";
  useEffect(() => { onLockChange?.(busy || !!pending || blocked || !!prepared); return () => onLockChange?.(false); }, [busy, pending, blocked, prepared, onLockChange]);
  const preparar: PrepararOperacao = (comando, titulo, efeito, resumo, onConfirmed) => { if (!disabled && !lock.current) { setError(""); setPrepared({ comando, titulo, efeito, resumo, onConfirmed }); } };
  const refresh = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { await onRefresh(); setRevision(n => n + 1); setBlocked(false); setPending(null); setError(""); }
    catch (reason) { setError(mensagemOs(reason)); }
    finally { lock.current = false; setBusy(false); }
  };
  const execute = async (operation: Prepared) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(""); setNotice("");
    try {
      await executarComando(filialId, data.id, operation.comando);
    } catch (reason) {
      setError(mensagemOs(reason));
      const uncertain = !(reason instanceof OsRequestError) || ["unavailable", "unexpected"].includes(reason.kind);
      if (uncertain && "chaveIdempotencia" in operation.comando.input) setPending(operation);
      else { setPending(null); setBlocked(uncertain || (reason instanceof OsRequestError && reason.kind === "conflict")); }
      setPrepared(null); lock.current = false; setBusy(false); return;
    }
    operation.onConfirmed?.();
    setPrepared(null); setPending(null); setNotice(`${operation.titulo}: operação registrada com sucesso.`);
    try { await onRefresh(); setRevision(n => n + 1); setBlocked(false); }
    catch { setBlocked(true); setError("Operação confirmada. Não reenvie. Atualize o acompanhamento para consultar o estado atual."); }
    finally { lock.current = false; setBusy(false); }
  };
  return <section aria-label="Acompanhamento operacional" className="space-y-4" aria-busy={busy}>
    {notice && <p role="status" className="text-success">{notice}</p>}
    {error && <p role="alert" className="text-danger">{error}</p>}
    {pending && <div className="space-y-2"><p role="status">Resultado não confirmado. Os dados permanecem bloqueados para reenviar exatamente a mesma operação.</p><Button loading={busy} onClick={() => void execute(pending)}>Reenviar a mesma operação</Button></div>}
    {blocked && <Button loading={busy} onClick={() => void refresh()}>Atualizar acompanhamento</Button>}
    <OsTechnician data={data} filialId={filialId} administrador={administrador} tecnico={tecnico} disabled={disabled} preparar={preparar} />
    <OsTaxaDiagnostico data={data} administrador={administrador} disabled={disabled} preparar={preparar} />
    <Card className="space-y-3 p-4 sm:p-5"><h2 className="text-lg font-semibold">Execução técnica</h2>
      {!tecnico && <p>Somente o técnico atribuído ou administrador pode iniciar diagnóstico, executar serviços e consumir peças.</p>}
      {!authorized && <p>A execução e o uso de peças estão bloqueados até a autorização da proposta vigente.</p>}
      {tecnico && data.situacao === "RECEBIDA" && <Button disabled={disabled} onClick={() => preparar({ tipo: "diagnostico/iniciar", input: {} }, "Iniciar diagnóstico", "Registrar o início da avaliação técnica deste aparelho.")}>Iniciar diagnóstico</Button>}
      {tecnico && authorized && data.situacao === "AUTORIZADA" && <Button disabled={disabled} onClick={() => preparar({ tipo: "execucao/iniciar", input: {} }, "Iniciar execução", "Executar internamente o serviço autorizado na proposta vigente.")}>Iniciar execução</Button>}
      {tecnico && authorized && data.situacao === "EM_EXECUCAO" && <OperationForm disabled={disabled} action="Concluir serviço" onReview={() => preparar({ tipo: "execucao/concluir", input: { chaveIdempotencia: gerarUuid(), numeroVersao: data.propostaVigente!.numeroVersao, resultadoTecnico: resultado, condicaoFinal: condicao, garantiaPrazoDias: Number(prazo) } }, "Concluir serviço", "A conclusão técnica é definitiva. A OS ficará pronta para retirada, com os termos de garantia da proposta autorizada.", `${resultado} · Condição final: ${condicao} · Garantia de ${prazo} dias`)}>
        <label className="block text-sm font-medium">Resultado técnico<Textarea required maxLength={2000} value={resultado} onChange={e => setResultado(e.target.value)} /></label>
        <label className="block text-sm font-medium">Condição final do aparelho<Textarea required maxLength={2000} value={condicao} onChange={e => setCondicao(e.target.value)} /></label>
        <label className="block text-sm font-medium">Prazo individual da garantia em dias corridos<Input type="number" required min={1} max={2147483647} step={1} value={prazo} onChange={e => setPrazo(e.target.value)} /></label>
        <p className="text-sm">Garantia individual: {data.propostaVigente?.condicoesGarantia ?? "Sem termos informados na proposta. Não há prazo padrão presumido."}</p>
      </OperationForm>}
    </Card>
    {data.situacao === "AGUARDANDO_DECISAO" && data.propostaVigente?.situacao === "AGUARDANDO_DECISAO" && <Card className="space-y-3 p-4 sm:p-5"><h2 className="text-lg font-semibold">Decisão presencial do cliente</h2><p>Registre somente a manifestação explícita sobre a versão {data.propostaVigente.numeroVersao}.</p><OperationForm disabled={disabled} action="Registrar decisão presencial" onReview={() => preparar({ tipo: "decisoes/presencial", input: { chaveIdempotencia: gerarUuid(), numeroVersao: data.propostaVigente!.numeroVersao, tipo: decisao, clienteIdentificacao: cliente, referenciaManifestacao: referencia } }, "Registrar decisão presencial", decisao === "AUTORIZADA" ? "Registrar a autorização explícita do cliente para a versão apresentada." : "A recusa impede reparo e deixa o aparelho aguardando retirada, sem cobrança de diagnóstico não autorizado.", `${decisao === "AUTORIZADA" ? "Autorização" : "Recusa"} · Cliente: ${cliente} · Referência: ${referencia}`)}>
      <label className="block text-sm font-medium">Decisão<select className={selectClass} value={decisao} onChange={e => setDecisao(e.target.value as typeof decisao)}><option value="AUTORIZADA">Autorizar versão apresentada</option><option value="RECUSADA">Recusar versão apresentada</option></select></label>
      <label className="block text-sm font-medium">Identificação do cliente<Input required maxLength={200} value={cliente} onChange={e => setCliente(e.target.value)} /></label>
      <label className="block text-sm font-medium">Referência da manifestação explícita<Textarea required maxLength={1000} value={referencia} onChange={e => setReferencia(e.target.value)} /></label>
    </OperationForm></Card>}
    <OsParts data={data} filialId={filialId} administrador={administrador} tecnico={tecnico} disabled={disabled} revision={revision} preparar={preparar} />
    <OsPayments data={data} filialId={filialId} administrador={administrador} disabled={disabled} revision={revision} preparar={preparar} onSaldos={setSaldos} />
    {data.retornoGarantia && <OsGarantia data={data} filialId={filialId} administrador={administrador} disabled={disabled} preparar={preparar} />}
    <Card className="space-y-3 p-4 sm:p-5"><h2 className="text-lg font-semibold">Retirada e garantia</h2>
      {data.conclusao && <><p>Resultado técnico: {data.conclusao.resultadoTecnico}</p><p>Condição final: {data.conclusao.condicaoFinal}</p><p>Concluído em {formatarData(data.conclusao.concluidaEm)}</p></>}
      {data.garantia && <><p>Garantia individual: {data.garantia.termos ?? "Sem termos informados na proposta"}</p><p>{data.garantia.inicioEm ? `Início da garantia: ${formatarData(data.garantia.inicioEm)}` : "A garantia começa na entrega efetiva ao cliente."}</p></>}
      {["PRONTA_PARA_RETIRADA", "RECUSADA_AGUARDANDO_RETIRADA"].includes(data.situacao) && <>
        {administrador && saldoPendente && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={excecao} onChange={event => setExcecao(event.target.checked)} disabled={disabled} />Autorizar retirada excepcional com saldo pendente</label>}
        <OperationForm disabled={disabled || !!saldos?.pendenteDiscriminacao || (saldoPendente && !(administrador && excecao))} action="Registrar retirada" onReview={() => preparar({ tipo: "retirada", input: { chaveIdempotencia: gerarUuid(), recebedorIdentificacao: recebedor, ...(saldoPendente && excecao && administrador ? { excecaoFinanceira: { confirmada: true, justificativa: motivoExcecao } } : {}) } }, "Registrar retirada", saldoPendente && excecao ? "Confirme a entrega e o encerramento da custódia. O saldo integral continuará a receber." : data.situacao === "PRONTA_PARA_RETIRADA" ? "Confirme a entrega efetiva e o início da garantia individual." : "Confirme a entrega após recusa e o encerramento da custódia.", `Recebedor: ${recebedor}${saldoPendente && excecao ? ` · Justificativa: ${motivoExcecao}` : ""}`)}>
        <p className="text-sm">A retirada comum exige quitação do saldo a receber.</p>
        <label className="block text-sm font-medium">Identificação do recebedor<Input required maxLength={200} value={recebedor} onChange={e => setRecebedor(e.target.value)} /></label>
        {administrador && saldoPendente && excecao && <label className="block text-sm font-medium">Justificativa da retirada excepcional<Textarea required maxLength={500} value={motivoExcecao} onChange={event => setMotivoExcecao(event.target.value)} /></label>}
      </OperationForm></>}
      {data.retirada && <p>Entregue a {data.retirada.recebedorIdentificacao} em {formatarData(data.retirada.entregueEm)}.</p>}
      {data.garantia?.prazoDias && <p>Prazo individual: {data.garantia.prazoDias} dias corridos.</p>}
      {data.situacao === "ENCERRADA" && data.motivoEncerramento === "REPARO_REALIZADO" && <>
        <p>{vigenciaGarantiaTexto[data.garantia?.vigencia ?? "INDETERMINAVEL"]}</p>
        {!disabled && <Link className="inline-flex min-h-11 items-center font-semibold text-interactive underline" href={`/app/ordens-servico/nova?filialId=${encodeURIComponent(filialId)}&origemGarantia=${encodeURIComponent(data.id)}`}>Abrir retorno em garantia</Link>}
      </>}
      {!!data.retornosGarantia?.length && <ul aria-label="Retornos em garantia" className="divide-y divide-line rounded-control border border-line">
        {data.retornosGarantia.map(retorno => {
          const title = `Retorno de ${formatarData(retorno.criadaEm)}`;
          const actions = <RecordActions record={title} actions={[{
            label: "Ver retorno", ariaLabel: `Ver ${title.toLowerCase()}`,
            href: `/app/ordens-servico/${retorno.id}?filialId=${encodeURIComponent(filialId)}`,
          }]} />;
          return <li key={retorno.id} className="px-4 xl:grid xl:grid-cols-[1fr_auto] xl:items-center xl:gap-3 xl:py-2">
            <ResponsiveRecordContent title={title} fields={[]} actions={actions} desktop={<><p>{title}</p>{actions}</>} />
          </li>;
        })}
      </ul>}
    </Card>
    <Dialog open={!!prepared} onOpenChange={open => { if (!busy && !open) setPrepared(null); }}><DialogContent onEscapeKeyDown={event => { if (busy) event.preventDefault(); }} onPointerDownOutside={event => { if (busy) event.preventDefault(); }}>
      <DialogHeader><DialogTitle>{prepared?.titulo}</DialogTitle><DialogDescription>{prepared?.efeito}</DialogDescription></DialogHeader>
      <DialogBody className="space-y-2 break-words"><p className="break-all">OS: {data.id}</p>{data.propostaVigente && prepared && !("referenciaId" in prepared.comando) && <p>Versão da proposta: {data.propostaVigente.numeroVersao}</p>}{prepared?.resumo && <p>{prepared.resumo}</p>}</DialogBody>
      <DialogFooter><Button variant="secondary" disabled={busy} onClick={() => setPrepared(null)}>Cancelar</Button><Button loading={busy} onClick={() => prepared && void execute(prepared)}>Confirmar operação</Button></DialogFooter>
    </DialogContent></Dialog>
  </section>;
}
