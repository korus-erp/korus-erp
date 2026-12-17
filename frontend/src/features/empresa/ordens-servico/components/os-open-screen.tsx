"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageTitle } from "@/components/ui/page-title";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Input } from "@/components/ui/input";
import { MaskedInput } from "@/components/ui/masked-input";
import { Textarea } from "@/components/ui/textarea";
import { gerarUuid } from "@/lib/uuid";
import { abrirOs, consultarOs, mensagemOs, OsRequestError } from "../services/os-http";
import { validarRecepcao, vigenciaGarantiaTexto, type Detalhe, type Recepcao } from "../model/os";
type Draft = { cpf: string; nome: string; telefone: string; marca: string; modelo: string; cor: string; imei: string; serial: string; defeito: string; checklist: { item: string; condicao: string; observacao: string }[] };
const initial: Draft = { cpf: "", nome: "", telefone: "", marca: "", modelo: "", cor: "", imei: "", serial: "", defeito: "", checklist: [{ item: "", condicao: "", observacao: "" }] };
const optional = (v: string) => v.trim() || null;
export function OsOpenScreen({ filialId, anexosHabilitados=false, origemGarantiaId }: { anexosHabilitados?:boolean; filialId: string | null; origemGarantiaId?: string }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(initial), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const pending = useRef<Recepcao | null>(null), lock = useRef(false);
  const [origem, setOrigem] = useState<Detalhe | null>(null);
  const [erroOrigem, setErroOrigem] = useState<string | null>(null);
  const [tentativaOrigem, setTentativaOrigem] = useState(0);
  const [entregante, setEntregante] = useState("");
  const [conferido, setConferido] = useState(false);
  const [divergente, setDivergente] = useState(false);
  useEffect(() => {
    if (!origemGarantiaId || !filialId) return;
    const controle = new AbortController();
    void consultarOs(filialId, origemGarantiaId, fetch, controle.signal).then(os => {
      if (controle.signal.aborted) return;
      if (os.filialId !== filialId || os.situacao !== "ENCERRADA" || os.motivoEncerramento !== "REPARO_REALIZADO") {
        setErroOrigem("O retorno exige uma OS encerrada com reparo na filial selecionada.");
        return;
      }
      setOrigem(os);
      setDraft(anterior => ({ ...anterior, ...os.cliente, marca: os.aparelho.marca ?? "", modelo: os.aparelho.modelo ?? "", cor: os.aparelho.cor ?? "" }));
    }).catch(reason => { if (!controle.signal.aborted) setErroOrigem(mensagemOs(reason)); });
    return () => controle.abort();
  }, [filialId, origemGarantiaId, tentativaOrigem]);
  const update = (key: keyof Omit<Draft, "checklist">, value: string) => { setDraft(d => ({ ...d, [key]: value })); setError(null); };
  const checklist = (index: number, key: "item" | "condicao" | "observacao", value: string) => { setDraft(d => ({ ...d, checklist: d.checklist.map((i, n) => n === index ? { ...i, [key]: value } : i) })); setError(null); };
  const payload = (): Recepcao => ({ chaveIdempotencia: gerarUuid(), cliente: { cpf: draft.cpf, nome: draft.nome, telefone: draft.telefone }, aparelho: { marca: optional(draft.marca), modelo: optional(draft.modelo), cor: optional(draft.cor), identificadores: [...(draft.imei.trim() ? [{ tipo: "IMEI" as const, valor: draft.imei.trim() }] : []), ...(draft.serial.trim() ? [{ tipo: "SERIAL" as const, valor: draft.serial.trim() }] : [])] }, defeitoRelatado: draft.defeito, checklist: draft.checklist.filter(i => i.item.trim() || i.condicao.trim() || i.observacao.trim()).map(i => ({ item: i.item, condicao: i.condicao, observacao: optional(i.observacao) })) });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (lock.current || !filialId) return;
    const command = pending.current ?? { ...payload(), ...(origem ? { osOrigemGarantiaId: origem.id, entreganteIdentificacao: entregante, aparelhoConferido: conferido, titularidadeDivergente: divergente } : {}) };
    const validation = validarRecepcao(command);
    if (validation) { setError(validation); return; }
    pending.current = command; lock.current = true; setBusy(true); setError(null);
    try { const result = await abrirOs(filialId, command); router.push(`/app/ordens-servico/${result.ordemServico.id}?filialId=${encodeURIComponent(filialId)}`); }
    catch (reason) { setError(mensagemOs(reason)); const retrySame = reason instanceof OsRequestError && (reason.kind === "unavailable" || reason.kind === "unexpected"); setUncertain(retrySame); if (!retrySame) pending.current = null; }
    finally { lock.current = false; setBusy(false); }
  };
  if (!filialId) return <main className="space-y-6"><header><PageTitle>Abrir ordem de serviço</PageTitle><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">O aparelho será registrado em custódia.</p></header><Card className="p-5 sm:p-8"><EmptyState title="Selecione uma filial para abrir uma OS" description="" /></Card></main>;
  if (origemGarantiaId && !origem) return <main className="space-y-6"><PageTitle>Abrir retorno em garantia</PageTitle>{erroOrigem ? <ErrorState title="OS de origem indisponível" description={erroOrigem} onRetry={() => { setErroOrigem(null); setTentativaOrigem(value => value + 1); }} /> : <LoadingState message="Carregando OS de origem" />}</main>;
  const disabled = busy || uncertain;
  const field = (label: string, key: keyof Omit<Draft, "checklist">, maxLength: number) => <label className="block text-sm font-medium text-ink">{label}{key === "cpf" || key === "telefone" ? <MaskedInput mask={key === "cpf" ? "cpf" : "phone"} value={draft[key]} onChange={value => update(key, value)} disabled={disabled} autoComplete={key === "telefone" ? "tel" : "off"} /> : <Input value={draft[key]} onChange={e => update(key, e.target.value)} disabled={disabled} maxLength={maxLength} />}</label>;
  return <main className="space-y-6"><div><BackLink href={origem ? `/app/ordens-servico/${origem.id}?filialId=${encodeURIComponent(filialId)}` : `/app/ordens-servico?filialId=${encodeURIComponent(filialId)}`} label={origem ? "Voltar à OS de origem" : "Voltar às ordens de serviço"} /><PageTitle>{origem ? "Abrir retorno em garantia" : "Abrir ordem de serviço"}</PageTitle><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">O aparelho será registrado em custódia. {anexosHabilitados ? "Após abrir a OS, você poderá adicionar fotos e anexos no detalhe." : "Fotos e anexos ainda estão indisponíveis."}</p></div><form onSubmit={submit} className="space-y-5" aria-busy={busy}>
    <Card className="space-y-4 p-5"><h2 className="text-lg font-semibold">Cliente</h2>{origem ? <p>Cliente da OS de origem: {origem.cliente.nome}</p> : <div className="grid gap-4 md:grid-cols-3">{field("CPF", "cpf", 20)}{field("Nome", "nome", 120)}{field("Telefone com DDD", "telefone", 20)}</div>}</Card>
    {origem && <Card className="space-y-4 p-5">
      <h2 className="text-lg font-semibold">Recepção do retorno</h2>
      <p>Vigência informada: {vigenciaGarantiaTexto[origem.garantia?.vigencia ?? "INDETERMINAVEL"]}. A cobertura será analisada após o diagnóstico.</p>
      <label className="block text-sm font-medium">Identificação do entregante<Input required disabled={disabled} value={entregante} maxLength={200} onChange={event => setEntregante(event.target.value)} /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={disabled} checked={divergente} onChange={event => setDivergente(event.target.checked)} />Há divergência de titularidade</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" required disabled={disabled} checked={conferido} onChange={event => setConferido(event.target.checked)} />Conferi fisicamente o aparelho e sua identificação</label>
      {origem.aparelho.identificadores.length > 0 && <p>Informe abaixo o IMEI ou número de série conferido no aparelho.</p>}
    </Card>}
    <Card className="space-y-4 p-5"><h2 className="text-lg font-semibold">Aparelho</h2><p className="text-sm text-muted">Informe marca, modelo ou identificador.</p><div className="grid gap-4 md:grid-cols-3">{field("Marca", "marca", 60)}{field("Modelo", "modelo", 60)}{field("Cor", "cor", 40)}{field("IMEI (opcional)", "imei", 20)}{field("Número de série (opcional)", "serial", 100)}</div></Card>
    <Card className="space-y-4 p-5"><h2 className="text-lg font-semibold">Entrada e checklist</h2><label className="block text-sm font-medium">Defeito relatado<Textarea value={draft.defeito} onChange={e => update("defeito", e.target.value)} disabled={disabled} maxLength={1000} /></label><p className="text-sm text-muted">Descreva os itens e condições observados. Não há lista padronizada aprovada.</p>{draft.checklist.map((item, index) => <div key={index} className="grid gap-3 rounded-control border border-line p-3 md:grid-cols-[1fr_1fr_1.5fr_auto]"><label className="text-sm font-medium">Item {index + 1}<Input value={item.item} onChange={e => checklist(index, "item", e.target.value)} disabled={disabled} maxLength={100} /></label><label className="text-sm font-medium">Condição<Input value={item.condicao} onChange={e => checklist(index, "condicao", e.target.value)} disabled={disabled} maxLength={100} /></label><label className="text-sm font-medium">Observação (opcional)<Input value={item.observacao} onChange={e => checklist(index, "observacao", e.target.value)} disabled={disabled} maxLength={500} /></label><Button variant="secondary" className="self-end" disabled={disabled || draft.checklist.length === 1} onClick={() => setDraft(d => ({ ...d, checklist: d.checklist.filter((_, n) => n !== index) }))}>Remover</Button></div>)}<Button variant="secondary" disabled={disabled || draft.checklist.length >= 50} onClick={() => setDraft(d => ({ ...d, checklist: [...d.checklist, { item: "", condicao: "", observacao: "" }] }))}>Adicionar item</Button></Card>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}{uncertain && <p role="status" className="text-sm text-warning">O resultado ainda não foi confirmado. Reenvie a mesma operação para verificar. Antes de iniciar outra tentativa com dados diferentes, consulte a lista: a abertura anterior pode ter sido concluída.</p>}<div className="flex flex-wrap gap-3"><Button type="submit" loading={busy}>{uncertain ? "Tentar novamente" : "Confirmar abertura"}</Button>{uncertain && <Button variant="secondary" onClick={() => { pending.current = null; setUncertain(false); setError(null); }}>Editar dados e iniciar nova tentativa</Button>}</div>
  </form></main>;
}
