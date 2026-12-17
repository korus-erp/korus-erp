"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogFooter } from "@/components/ui/dialog";
import { LoadingState } from "@/components/ui/states";
import { ResponsiveRecordContent } from "@/components/ui/record-card";
import { caixaUrl, solicitarCaixa } from "@/features/empresa/caixas/services/caixas-http";
import { formatarSaldo, rotuloCaixa, meiosPagamento, type CaixaResumo } from "@/features/empresa/caixas/model/caixa";
import { locaisRequest } from "@/features/empresa/locais/services/locais-http";
import type { Local } from "@/features/empresa/locais/model/local";
import { ErroPdv, solicitarPdv } from "../services/pdv-http";
import { chavePosVendaPendente, lerPosVendaPendente } from "../services/pos-venda-pendente";
import type { DetalheVenda, OperacaoPos, Pagina } from "../model/historico";
import { dataVenda, rotuloVenda } from "../model/historico";
import { centavos, decimal } from "../model/recebimento";
import { linhasRetorno, quantidadeRetorno, dividirLinha, avaliarPosVenda, comandoPosVenda, type ModoPos, type LinhaRetorno, type ComandoPos, type ParcelasEstorno } from "../model/pos-venda";
import { selectPdvInterativo } from "./select-pdv";

const campo = "grid min-w-0 gap-1.5 text-sm";
const titulos: Record<ModoPos, string> = { cancelar: "Cancelar venda", parcial: "Devolução parcial", integral: "Devolução integral", inspecionar: "Registrar inspeção" };
export function PosVendaDialog({ venda, filialId, usuarioId, modo, origem, onClose, onSuccess }: {
  venda: DetalheVenda; filialId: string; usuarioId: string; modo: ModoPos; origem?: OperacaoPos; onClose: () => void; onSuccess: (operacaoId?: string) => void;
}) {
  const storageKey = chavePosVendaPendente(usuarioId, filialId, venda.id);
  const [recuperado] = useState(() => lerPosVendaPendente(storageKey));
  const [linhas, setLinhas] = useState(() => linhasRetorno(venda, modo, origem));
  const [justificativa, setJustificativa] = useState("");
  const [caixaId, setCaixaId] = useState("");
  const [caixas, setCaixas] = useState<CaixaResumo[]>([]);
  const [locais, setLocais] = useState<Local[]>([]);
  const [auxiliar, setAuxiliar] = useState<"loading" | "ready" | "error">("loading");
  const [tentativa, setTentativa] = useState(0);
  const [parcelas, setParcelas] = useState<ParcelasEstorno>({});
  const [divisoes, setDivisoes] = useState<Record<string, string>>({});
  const [revisao, setRevisao] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [incerto, setIncerto] = useState<ComandoPos | null>(recuperado);
  const [erro, setErro] = useState("");
  const trava = useRef(false);
  const posterior = modo === "inspecionar";
  const formulario = { modo, linhas, parcelas, caixaId, justificativa, origem };
  const { total, soma, selecionadas, valido } = avaliarPosVenda(venda, formulario, locais);
  useEffect(() => {
    let ativo = true;
    async function carregar() {
      setAuxiliar("loading");
      try {
        const [caixasResposta, primeira] = await Promise.all([
          posterior ? Promise.resolve([]) : solicitarCaixa<CaixaResumo[]>(caixaUrl(filialId, "", new URLSearchParams({ estado: "ABERTO" }))),
          locaisRequest<Pagina<Local>>(filialId, "", { ativo: "true", limite: "100" }),
        ]);
        const lista = [...primeira.itens];
        for (let pagina = 2; (pagina - 1) * primeira.limite < primeira.total; pagina++) {
          const resposta = await locaisRequest<Pagina<Local>>(filialId, "", { ativo: "true", limite: "100", pagina: String(pagina) });
          lista.push(...resposta.itens);
        }
        if (ativo) { setCaixas(caixasResposta); setLocais(lista); setAuxiliar("ready"); }
      } catch { if (ativo) setAuxiliar("error"); }
    }
    void carregar(); return () => { ativo = false; };
  }, [filialId, posterior, tentativa]);
  function mudar(index: number, patch: Partial<LinhaRetorno>) { setLinhas(l => l.map((linha, i) => i === index ? { ...linha, ...patch } : linha)); }
  async function enviar(comando: ComandoPos) {
    if (trava.current) return;
    try { sessionStorage.setItem(storageKey, JSON.stringify(comando)); }
    catch { setErro("Não foi possível guardar a operação no navegador. Habilite o armazenamento desta sessão antes de confirmar."); return; }
    const jaIncerto = !!incerto;
    trava.current = true; setOcupado(true); setErro(""); setIncerto(comando);
    try {
      const resposta = await solicitarPdv<{ venda: { id: string }; posVenda: { operacaoId: string } }>(filialId, comando.path, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(comando.body),
      });
      if (resposta.venda.id !== venda.id || !resposta.posVenda?.operacaoId) throw new Error("Resposta incompleta");
      sessionStorage.removeItem(storageKey); setIncerto(null); onSuccess(comando.path.endsWith("/inspecoes") ? undefined : resposta.posVenda.operacaoId);
    } catch (e) {
      if (e instanceof ErroPdv && [400, 401, 403, 404, 409].includes(e.status) && !(jaIncerto && [401, 403].includes(e.status))) {
        sessionStorage.removeItem(storageKey);
        setIncerto(null); setRevisao(false);
        setErro(e.status === 409 ? "A venda, o estoque ou o caixa mudou. Feche este formulário e atualize o detalhe antes de tentar novamente." : "Operação rejeitada. Confira os dados e seu acesso. Os campos foram preservados.");
      } else setErro("Resultado não confirmado. Consulte usando a mesma operação antes de repetir qualquer estorno externo.");
    } finally { trava.current = false; setOcupado(false); }
  }
  return <Dialog open onOpenChange={open => { if (!open && !ocupado) onClose(); }}><DialogContent className="sm:max-w-3xl" closeDisabled={ocupado} onEscapeKeyDown={e => { if (ocupado) e.preventDefault(); }} onPointerDownOutside={e => e.preventDefault()}>
    <DialogHeader><DialogTitle>{recuperado ? "Recuperar operação pendente" : titulos[modo]}</DialogTitle><DialogDescription>{rotuloVenda(venda.id)} · {posterior ? "Inspecione os itens pendentes. Não gera novo estorno." : "Registre o estorno e a destinação dos itens. O histórico original será preservado."}</DialogDescription></DialogHeader>
    <DialogBody className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-subtle p-4 text-sm">
        <span>{venda.cliente?.nome ?? (venda.cliente ? "Cliente identificado" : "Cliente não identificado")}</span>
        {!posterior && <strong className="tabular-nums">Estorno total · {formatarSaldo(decimal(total))}</strong>}
      </div>
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {auxiliar === "loading" && <LoadingState spinnerOnly message="Consultando caixas e locais…" />}
      {auxiliar === "error" && <div role="alert"><p>Não foi possível consultar caixas e locais.</p><Button onClick={() => setTentativa(t => t + 1)}>Tentar novamente</Button></div>}
      {incerto && <div className="space-y-3"><p className="text-sm">Há uma operação sem resultado confirmado. Os dados e a chave foram preservados nesta sessão.</p><Button loading={ocupado} onClick={() => void enviar(incerto)}>Consultar resultado da operação</Button></div>}
      {!incerto && (revisao ? <div className="space-y-3 text-sm"><h3 className="font-semibold">Revise antes de confirmar</h3>{!posterior && <><p>{justificativa}</p><p>Caixa: {rotuloCaixa(caixaId)}</p></>}
        <ul className="divide-y divide-line">{selecionadas.map(l => {
          const resultado = l.resultado === "APTO_REVENDA" ? "Apta para revenda · " + locais.find(local => local.id === l.localId)?.descricao : l.resultado === "NAO_APTO_REVENDA" ? "Inapta para revenda" : "Pendente de inspeção";
          return <li className="px-4" key={l.chave}><ResponsiveRecordContent title={l.nome} fields={[{ label: "Quantidade", value: quantidadeRetorno(l) }, { label: "Inspeção", value: resultado }, { label: "Condição", value: l.condicao || "Pendente", fullWidth: true }, { label: "Destinação", value: l.destinacao || "Pendente", fullWidth: true }]} desktop={<div className="py-3">{quantidadeRetorno(l)} × {l.nome}<p>{resultado}</p>{l.condicao && <p>Condição: {l.condicao} · Destinação: {l.destinacao}</p>}</div>} /></li>;
        })}</ul>
        {!posterior && <><p className="font-semibold">Estorno total: {formatarSaldo(decimal(total))}</p><ul>{(venda.pagamentos ?? []).filter(p => parcelas[p.id]?.valor && centavos(parcelas[p.id].valor) > BigInt(0)).map(p => <li key={p.id}>{meiosPagamento[p.meio]} · {formatarSaldo(decimal(centavos(parcelas[p.id].valor)))}</li>)}</ul></>}
      </div> : <fieldset disabled={ocupado || !!incerto || auxiliar !== "ready"} className="min-w-0 space-y-5">
        {!posterior && <><label className={campo}>Caixa do estorno<select className={selectPdvInterativo} value={caixaId} onChange={e => setCaixaId(e.target.value)}><option value="">Selecione um caixa aberto</option>{caixas.map(c => <option key={c.id} value={c.id}>{rotuloCaixa(c.id)} · {dataVenda(c.abertaEm)}</option>)}</select></label>
          {!caixas.length && auxiliar === "ready" && <p role="status" className="text-sm text-warning">Abra um caixa nesta filial para registrar o estorno.</p>}
          <label className={campo}>Justificativa<Textarea value={justificativa} maxLength={500} onChange={e => setJustificativa(e.target.value)} /></label></>}
        {linhas.map((linha, index) => <fieldset key={linha.chave} className="min-w-0 space-y-3 rounded-control border border-line p-4"><legend className="px-1 font-semibold">{linha.nome}</legend><p className="text-sm text-muted">Disponível para esta operação: {linha.maximo}</p>
          {linha.unidadesDisponiveis ? <div className="space-y-2">{linha.unidadesDisponiveis.map((id, i) => <label className="flex min-h-11 items-center gap-3 text-sm" key={id}><input type="checkbox" disabled={modo === "cancelar" || modo === "integral"} checked={linha.unidadesIds.includes(id)} onChange={e => mudar(index, { unidadesIds: e.target.checked ? [...linha.unidadesIds, id] : linha.unidadesIds.filter(u => u !== id) })} />Unidade vendida {i + 1} · …{id.slice(-8)}</label>)}</div>
            : <label className={campo}>Quantidade de {linha.nome}<Input type="number" min={0} max={linha.maximo} step={1} value={linha.quantidade} disabled={modo === "cancelar" || modo === "integral"} onChange={e => mudar(index, { quantidade: e.target.value })} /></label>}
          {!linha.unidadesDisponiveis && quantidadeRetorno(linha) > 1 && <div className="flex flex-wrap items-end gap-3"><label className={campo}>Quantidade a separar de {linha.nome}<Input type="number" min={1} max={quantidadeRetorno(linha) - 1} value={divisoes[linha.chave] ?? "1"} onChange={e => setDivisoes({ ...divisoes, [linha.chave]: e.target.value })} /></label><Button variant="secondary" onClick={() => setLinhas(dividirLinha(linhas, index, Number(divisoes[linha.chave] ?? 1)))}>Separar condição<span className="sr-only"> de {linha.nome}</span></Button></div>}
          {quantidadeRetorno(linha) > 0 && <><label className={campo}>Inspeção de {linha.nome}<select className={selectPdvInterativo} value={linha.resultado} onChange={e => mudar(index, { resultado: e.target.value as LinhaRetorno["resultado"] })}><option value="PENDENTE_INSPECAO" disabled={posterior}>{posterior ? "Selecione o resultado" : "Pendente de inspeção"}</option><option value="APTO_REVENDA">APTA para revenda</option><option value="NAO_APTO_REVENDA">INAPTA para revenda</option></select></label>
            {linha.resultado !== "PENDENTE_INSPECAO" && <><label className={campo}>Condição de {linha.nome}<Textarea value={linha.condicao} maxLength={500} onChange={e => mudar(index, { condicao: e.target.value })} /></label><label className={campo}>Destinação de {linha.nome}<Input value={linha.destinacao} maxLength={500} onChange={e => mudar(index, { destinacao: e.target.value })} /></label>
              {linha.resultado === "APTO_REVENDA" && <label className={campo}>Local de {linha.nome}<select className={selectPdvInterativo} value={linha.localId} onChange={e => mudar(index, { localId: e.target.value })}><option value="">Selecione um local ativo</option>{locais.filter(l => l.ativo).map(l => <option key={l.id} value={l.id}>{l.descricao}</option>)}</select></label>}</>}
          </>}
        </fieldset>)}
        {!posterior && <div className="space-y-4 border-t border-line pt-4"><h3 className="font-semibold">Estornos dos pagamentos originais</h3><p className="text-sm">Total calculado: {formatarSaldo(decimal(total))}. Distribua exatamente esse valor.</p>
          {(venda.pagamentos ?? []).filter(p => centavos(p.remanescente) > BigInt(0)).map(p => {
            const parcela = parcelas[p.id] ?? { valor: "", confirmado: false };
            const nome = `${meiosPagamento[p.meio]} · ${p.ordem}`;
            return <div key={p.id} className="space-y-2"><label className={campo}>Valor a estornar · {nome}<Input inputMode="decimal" value={parcela.valor} onChange={e => setParcelas({ ...parcelas, [p.id]: { ...parcela, valor: e.target.value } })} /></label><p className="text-xs text-muted">Saldo do pagamento: {formatarSaldo(p.remanescente)}</p>
              {p.meio !== "DINHEIRO" && <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={parcela.confirmado} onChange={e => setParcelas({ ...parcelas, [p.id]: { ...parcela, confirmado: e.target.checked } })} />Estorno externo confirmado · {nome}</label>}</div>;
          })}<p className="text-sm">Distribuído: {formatarSaldo(decimal(soma))}</p><p className="text-xs text-muted">A confirmação é manual. O Korus não executa estornos bancários.</p>
        </div>}
      </fieldset>)}
    </DialogBody>
    <DialogFooter><Button variant="secondary" disabled={ocupado} onClick={() => revisao && !incerto ? setRevisao(false) : onClose()}>{revisao && !incerto ? "Voltar e editar" : "Voltar ao detalhe"}</Button>
      {!incerto && (revisao ? <Button variant={modo === "cancelar" ? "destructive" : "primary"} loading={ocupado} onClick={() => void enviar(comandoPosVenda(venda, formulario, crypto.randomUUID()))}>{modo === "cancelar" ? "Confirmar cancelamento" : posterior ? "Confirmar inspeção" : "Confirmar devolução"}</Button> : <Button disabled={auxiliar !== "ready" || !valido} onClick={() => { setErro(""); setRevisao(true); }}>Revisar operação</Button>)}</DialogFooter>
  </DialogContent></Dialog>;
}
