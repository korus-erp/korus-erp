"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody } from "@/components/ui/dialog";
import { LoadingState, EmptyState } from "@/components/ui/states";
import { Table, TableHeader, TableHead, TableRow, TableBody, TableCell } from "@/components/ui/table";
import { RecordActions } from "@/components/ui/record-actions";
import { formatarDataCaixa, formatarSaldo } from "@/features/empresa/caixas/model/caixa";
import { solicitarPdv, ErroPdv } from "../services/pdv-http";
import { selectPdv, selectPdvInterativo } from "./select-pdv";

type Solicitacao = {
  id: string; vendaId: string; solicitanteId: string; solicitadaEm: string; estado: string;
  versaoAtual: number; justificativa: string; justificativaDecisao: string | null;
  fotografia: { divergenciaPrecoOrcamento?: boolean; ajuste: { tipo: "DESCONTO" | "ACRESCIMO" }; subtotal: string; valorMonetario: string; totalLiquido: string; limite: string };
};
type Pagina = { itens: Solicitacao[]; total: number; pagina: number; limite: number };
type Decisao = { path: string; body: { decisao: string; justificativa?: string; chaveIdempotencia: string; versaoEsperada: number } };

export function PdvAprovacoes({ filialId, onClose }: { filialId: string; onClose: () => void }) {
  const [estado, setEstado] = useState("PENDENTE");
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState<Pagina | null>(null);
  const [revisao, setRevisao] = useState(0);
  const [selecionada, setSelecionada] = useState<Solicitacao | null>(null);
  const [decisao, setDecisao] = useState("");
  const [nota, setNota] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [pendente, setPendente] = useState<Decisao | null>(null);
  const lock = useRef(false);
  useEffect(() => {
    let ativa = true;
    void solicitarPdv<Pagina>(filialId, "/aprovacoes?" + new URLSearchParams({ estado, pagina: String(pagina), limite: "10" }))
      .then(d => { if (ativa) setDados(d); })
      .catch(e => { if (ativa) setErro(e instanceof ErroPdv && e.status === 403 ? "Acesso restrito ao Administrador da filial." : "Não foi possível consultar a fila."); });
    return () => { ativa = false; };
  }, [filialId, estado, pagina, revisao]);
  async function enviar(cmd: Decisao) {
    if (lock.current) return;
    lock.current = true; setOcupado(true); setPendente(cmd); setErro("");
    try {
      await solicitarPdv(filialId, cmd.path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cmd.body) });
      setPendente(null); setSelecionada(null); setDecisao(""); setDados(null); setRevisao(v => v + 1);
    } catch (e) {
      if (e instanceof ErroPdv && e.status < 500) {
        setPendente(null);
        setErro(e.status === 409 ? "A solicitação mudou, foi resolvida ou invalidada. Volte à fila e atualize antes de decidir." : "Não foi possível registrar a decisão. Confira os dados e o acesso.");
      } else setErro("Resultado não confirmado. Repita a mesma decisão para confirmar o resultado.");
    } finally { lock.current = false; setOcupado(false); }
  }
  const protegido = ocupado || !!pendente;
  return <Dialog open onOpenChange={open => { if (!open && !protegido) onClose(); }}>
    <DialogContent className="sm:max-w-4xl" onEscapeKeyDown={e => { if (protegido) e.preventDefault(); }} onInteractOutside={e => { if (protegido) e.preventDefault(); }}>
      <DialogHeader><DialogTitle>Aprovações de descontos e acréscimos</DialogTitle><DialogDescription>Solicitações da filial ativa</DialogDescription></DialogHeader>
      <DialogBody className="space-y-5">
        {erro && <p role="alert" className="rounded-control bg-danger/10 p-3 text-sm text-danger">{erro}</p>}
        {pendente && <Button loading={ocupado} onClick={() => void enviar(pendente)}>Confirmar resultado da decisão</Button>}
        {selecionada ? <div className="min-w-0 space-y-4">
          <Button variant="secondary" disabled={protegido} onClick={() => { setSelecionada(null); setDecisao(""); }}>Voltar à fila</Button>
          <h2 className="font-semibold">Venda …{selecionada.vendaId.slice(-8)}</h2>
          <p className="text-sm text-muted">Solicitada em {formatarDataCaixa(new Date(selecionada.solicitadaEm))}</p>
          {selecionada.fotografia.divergenciaPrecoOrcamento && <p className="text-sm">Um preço do orçamento diferia do catálogo na conversão. Todo ajuste adicional exige aprovação.</p>}
          <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
            {Object.entries({ "Total original": formatarSaldo(selecionada.fotografia.subtotal), [selecionada.fotografia.ajuste.tipo === "DESCONTO" ? "Desconto" : "Acréscimo"]: formatarSaldo(selecionada.fotografia.valorMonetario), "Total após ajuste": formatarSaldo(selecionada.fotografia.totalLiquido), "Limite aplicável": selecionada.fotografia.limite + "%", Estado: selecionada.estado }).map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="text-sm">{v}</dd></div>)}
          </dl>
          <p className="break-words text-sm"><strong>Justificativa</strong><br />{selecionada.justificativa}</p>
          {selecionada.justificativaDecisao && <p className="break-words text-sm">{selecionada.justificativaDecisao}</p>}
          {selecionada.estado === "PENDENTE" && <fieldset disabled={protegido} className="space-y-4">
            <div className="flex flex-wrap gap-3"><Button onClick={() => setDecisao("APROVAR")}>Aprovar</Button><Button variant="secondary" onClick={() => setDecisao("REJEITAR")}>Rejeitar</Button></div>
            {decisao && <><label className="grid gap-2 text-sm">{decisao === "REJEITAR" ? "Justificativa da rejeição (obrigatória)" : "Observação (opcional)"}<textarea className={selectPdv} maxLength={500} value={nota} onChange={e => setNota(e.target.value)} /></label>
              <Button disabled={decisao === "REJEITAR" && !nota.trim()} onClick={() => void enviar({
                path: "/" + selecionada.vendaId + "/aprovacoes/" + selecionada.id + "/decisao",
                body: { decisao, ...(nota.trim() ? { justificativa: nota.trim() } : {}), chaveIdempotencia: crypto.randomUUID(), versaoEsperada: selecionada.versaoAtual },
              })}>Confirmar {decisao === "APROVAR" ? "aprovação" : "rejeição"}</Button></>}
          </fieldset>}
        </div> : <>
          <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
            <label className="grid min-w-0 flex-1 gap-2 text-sm sm:max-w-xs">Estado<select className={selectPdvInterativo} value={estado} onChange={e => { setDados(null); setErro(""); setEstado(e.target.value); setPagina(1); }}>{["PENDENTE", "APROVADA", "REJEITADA", "INVALIDADA"].map(v => <option key={v} value={v}>{v}</option>)}</select></label>
            <Button variant="secondary" onClick={() => { setDados(null); setErro(""); setRevisao(v => v + 1); }}>Atualizar fila</Button>
          </div>
          {!dados ? !erro && <LoadingState message="Consultando solicitações…" /> : !dados.itens.length ? <EmptyState title="Nenhuma solicitação neste estado" description="" /> :
            <Table aria-label="Solicitações de aprovação"><TableHeader><TableRow><TableHead>Solicitação</TableHead><TableHead>Original</TableHead><TableHead>Ajuste</TableHead><TableHead>Total líquido</TableHead><TableHead mobileRole="actions">Ações</TableHead></TableRow></TableHeader>
              <TableBody>{dados.itens.map(s => <TableRow key={s.id}><TableCell>{formatarDataCaixa(new Date(s.solicitadaEm))}<span className="block text-xs text-muted">{s.estado}</span></TableCell><TableCell>{formatarSaldo(s.fotografia.subtotal)}</TableCell><TableCell>{formatarSaldo(s.fotografia.valorMonetario)}</TableCell><TableCell>{formatarSaldo(s.fotografia.totalLiquido)}</TableCell><TableCell><RecordActions record={formatarDataCaixa(new Date(s.solicitadaEm))} actions={[
                { label: "Ver solicitação", onAction: () => { setSelecionada(s); setNota(""); } },
              ]} /></TableCell></TableRow>)}</TableBody>
            </Table>}
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm"><span>Página {pagina} · {dados?.total ?? 0} solicitações</span><div className="flex gap-2"><Button variant="secondary" disabled={!dados || pagina === 1} onClick={() => { setDados(null); setPagina(p => p - 1); }}>Anterior</Button><Button variant="secondary" disabled={!dados || pagina * dados.limite >= dados.total} onClick={() => { setDados(null); setPagina(p => p + 1); }}>Próxima</Button></div></div>
        </>}
      </DialogBody>
    </DialogContent>
  </Dialog>;
}
