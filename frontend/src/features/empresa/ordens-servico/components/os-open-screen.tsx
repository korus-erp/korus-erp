"use client";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { BackLink } from "@/components/ui/back-link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageTitle } from "@/components/ui/page-title";
import { EmptyState } from "@/components/ui/states";
import { Input } from "@/components/ui/input";
import { MaskedInput } from "@/components/ui/masked-input";
import { Textarea } from "@/components/ui/textarea";
import { gerarUuid } from "@/lib/uuid";
import { abrirOs, mensagemOs, OsRequestError } from "../services/os-http";
import { validarRecepcao, type Recepcao } from "../model/os";
type Draft = { cpf: string; nome: string; telefone: string; marca: string; modelo: string; cor: string; imei: string; serial: string; defeito: string; checklist: { item: string; condicao: string; observacao: string }[] };
const initial: Draft = { cpf: "", nome: "", telefone: "", marca: "", modelo: "", cor: "", imei: "", serial: "", defeito: "", checklist: [{ item: "", condicao: "", observacao: "" }] };
const optional = (v: string) => v.trim() || null;
export function OsOpenScreen({ filialId, anexosHabilitados=false }: { anexosHabilitados?:boolean; filialId: string | null }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(initial), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const pending = useRef<Recepcao | null>(null), lock = useRef(false);
  const update = (key: keyof Omit<Draft, "checklist">, value: string) => { setDraft(d => ({ ...d, [key]: value })); setError(null); };
  const checklist = (index: number, key: "item" | "condicao" | "observacao", value: string) => { setDraft(d => ({ ...d, checklist: d.checklist.map((i, n) => n === index ? { ...i, [key]: value } : i) })); setError(null); };
  const payload = (): Recepcao => ({ chaveIdempotencia: gerarUuid(), cliente: { cpf: draft.cpf, nome: draft.nome, telefone: draft.telefone }, aparelho: { marca: optional(draft.marca), modelo: optional(draft.modelo), cor: optional(draft.cor), identificadores: [...(draft.imei.trim() ? [{ tipo: "IMEI" as const, valor: draft.imei.trim() }] : []), ...(draft.serial.trim() ? [{ tipo: "SERIAL" as const, valor: draft.serial.trim() }] : [])] }, defeitoRelatado: draft.defeito, checklist: draft.checklist.filter(i => i.item.trim() || i.condicao.trim() || i.observacao.trim()).map(i => ({ item: i.item, condicao: i.condicao, observacao: optional(i.observacao) })) });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (lock.current || !filialId) return;
    const command = pending.current ?? payload(), validation = validarRecepcao(command);
    if (validation) { setError(validation); return; }
    pending.current = command; lock.current = true; setBusy(true); setError(null);
    try { const result = await abrirOs(filialId, command); router.push(`/app/ordens-servico/${result.ordemServico.id}?filialId=${encodeURIComponent(filialId)}`); }
    catch (reason) { setError(mensagemOs(reason)); const retrySame = reason instanceof OsRequestError && (reason.kind === "unavailable" || reason.kind === "unexpected"); setUncertain(retrySame); if (!retrySame) pending.current = null; }
    finally { lock.current = false; setBusy(false); }
  };
  if (!filialId) return <main className="space-y-6"><header><PageTitle>Abrir ordem de serviço</PageTitle><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">O aparelho será registrado em custódia.</p></header><Card className="p-5 sm:p-8"><EmptyState title="Selecione uma filial para abrir uma OS" description="" /></Card></main>;
  const disabled = busy || uncertain;
  const field = (label: string, key: keyof Omit<Draft, "checklist">, maxLength: number) => <label className="block text-sm font-medium text-ink">{label}{key === "cpf" || key === "telefone" ? <MaskedInput mask={key === "cpf" ? "cpf" : "phone"} value={draft[key]} onChange={value => update(key, value)} disabled={disabled} autoComplete={key === "telefone" ? "tel" : "off"} /> : <Input value={draft[key]} onChange={e => update(key, e.target.value)} disabled={disabled} maxLength={maxLength} />}</label>;
  return <main className="space-y-6"><div><BackLink href={`/app/ordens-servico?filialId=${encodeURIComponent(filialId)}`} label="Voltar às ordens de serviço" /><PageTitle>Abrir ordem de serviço</PageTitle><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">O aparelho será registrado em custódia. {anexosHabilitados ? "Após abrir a OS, você poderá adicionar fotos e anexos no detalhe." : "Fotos e anexos ainda estão indisponíveis."}</p></div><form onSubmit={submit} className="space-y-5" aria-busy={busy}>
    <Card className="space-y-4 p-5"><h2 className="text-lg font-semibold">Cliente</h2><div className="grid gap-4 md:grid-cols-3">{field("CPF", "cpf", 20)}{field("Nome", "nome", 120)}{field("Telefone com DDD", "telefone", 20)}</div></Card>
    <Card className="space-y-4 p-5"><h2 className="text-lg font-semibold">Aparelho</h2><p className="text-sm text-muted">Informe marca, modelo ou identificador.</p><div className="grid gap-4 md:grid-cols-3">{field("Marca", "marca", 60)}{field("Modelo", "modelo", 60)}{field("Cor", "cor", 40)}{field("IMEI (opcional)", "imei", 20)}{field("Número de série (opcional)", "serial", 100)}</div></Card>
    <Card className="space-y-4 p-5"><h2 className="text-lg font-semibold">Entrada e checklist</h2><label className="block text-sm font-medium">Defeito relatado<Textarea value={draft.defeito} onChange={e => update("defeito", e.target.value)} disabled={disabled} maxLength={1000} /></label><p className="text-sm text-muted">Descreva os itens e condições observados. Não há lista padronizada aprovada.</p>{draft.checklist.map((item, index) => <div key={index} className="grid gap-3 rounded-control border border-line p-3 md:grid-cols-[1fr_1fr_1.5fr_auto]"><label className="text-sm font-medium">Item {index + 1}<Input value={item.item} onChange={e => checklist(index, "item", e.target.value)} disabled={disabled} maxLength={100} /></label><label className="text-sm font-medium">Condição<Input value={item.condicao} onChange={e => checklist(index, "condicao", e.target.value)} disabled={disabled} maxLength={100} /></label><label className="text-sm font-medium">Observação (opcional)<Input value={item.observacao} onChange={e => checklist(index, "observacao", e.target.value)} disabled={disabled} maxLength={500} /></label><Button variant="secondary" className="self-end" disabled={disabled || draft.checklist.length === 1} onClick={() => setDraft(d => ({ ...d, checklist: d.checklist.filter((_, n) => n !== index) }))}>Remover</Button></div>)}<Button variant="secondary" disabled={disabled || draft.checklist.length >= 50} onClick={() => setDraft(d => ({ ...d, checklist: [...d.checklist, { item: "", condicao: "", observacao: "" }] }))}>Adicionar item</Button></Card>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}{uncertain && <p role="status" className="text-sm text-warning">O resultado ainda não foi confirmado. Reenvie a mesma operação para verificar. Antes de iniciar outra tentativa com dados diferentes, consulte a lista: a abertura anterior pode ter sido concluída.</p>}<div className="flex flex-wrap gap-3"><Button type="submit" loading={busy}>{uncertain ? "Tentar novamente" : "Confirmar abertura"}</Button>{uncertain && <Button variant="secondary" onClick={() => { pending.current = null; setUncertain(false); setError(null); }}>Editar dados e iniciar nova tentativa</Button>}</div>
  </form></main>;
}
