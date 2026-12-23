"use client";
import { gerarUuid } from "@/lib/uuid";

import { useEffect, useRef, useState } from "react";
import { brandStyle } from "@/config/brand";
import { marcaPublicada } from "@/config/white-label";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatarMoedaBRL, tokenFromFragment, type PropostaPublica, type ResultadoDecisao, type TipoDecisao } from "../model/proposta";
import { consultarLogoProposta, consultarProposta, decidirProposta, PropostaRequestError } from "../services/proposta-http";
import { PropostaConsulta, PropostaEstado, PropostaHeader, PropostaResultado } from "./proposta-view";

type Command = { chaveIdempotencia: string; numeroVersao: number; tipo: TipoDecisao };
type State = "carregando" | "pronta" | "indisponivel" | "erro" | "conflito" | "incerto" | "concluida";

export function PropostaScreen() {
  const token = useRef<string | undefined>(undefined);
  const pending = useRef<Command | null>(null);
  const lock = useRef(false);
  const [state, setState] = useState<State>("carregando");
  const [proposal, setProposal] = useState<PropostaPublica | null>(null);
  const [logo, setLogo] = useState<{ proposta: PropostaPublica; url: string }>();
  const [result, setResult] = useState<ResultadoDecisao | null>(null);
  const [selected, setSelected] = useState<TipoDecisao | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    token.current ??= tokenFromFragment(window.location.hash);
    if (window.location.hash || window.location.search) window.history.replaceState(window.history.state, "", window.location.pathname);
    if (!token.current) { setState("indisponivel"); return; }
    const controller = new AbortController();
    let urlLogo: string | undefined;
    const tokenDaConsulta = token.current;
    setState("carregando");
    consultarProposta(tokenDaConsulta, fetch, controller.signal).then(value => {
      if (controller.signal.aborted) return;
      setProposal(value);
      setState("pronta");
      if (value.temaPublicado?.temLogo) {
        void consultarLogoProposta(tokenDaConsulta, value.temaPublicado.versao, controller.signal).then(blob => {
          if (!blob || controller.signal.aborted) return;
          urlLogo = URL.createObjectURL(blob);
          setLogo({ proposta: value, url: urlLogo });
        }).catch(() => {});
      }
    }, error => {
      if (controller.signal.aborted) return;
      setState(error instanceof PropostaRequestError && error.kind === "indisponivel" ? "indisponivel" : "erro");
    });
    return () => {
      controller.abort();
      if (urlLogo) URL.revokeObjectURL(urlLogo);
    };
  }, [retry]);

  const choose = (type: TipoDecisao) => {
    if (state !== "pronta" || !proposal || lock.current || pending.current) return;
    setSelected(type);
    setConfirmOpen(true);
  };
  const decide = async () => {
    if (!proposal || !token.current || !selected || lock.current || !["pronta", "incerto"].includes(state)) return;
    const command = pending.current ?? { chaveIdempotencia: gerarUuid(), numeroVersao: proposal.numeroVersao, tipo: selected };
    if (command.numeroVersao !== proposal.numeroVersao || command.tipo !== selected) return;
    pending.current = command;
    lock.current = true;
    setBusy(true);
    try {
      const decision = await decidirProposta(token.current, command);
      setResult(decision);
      setState("concluida");
      setConfirmOpen(false);
    } catch (error) {
      setConfirmOpen(false);
      if (error instanceof PropostaRequestError && error.kind === "conflito") setState("conflito");
      else if (error instanceof PropostaRequestError && error.kind === "indisponivel") setState("indisponivel");
      else setState("incerto");
    } finally { lock.current = false; setBusy(false); }
  };
  const retryDecision = () => {
    if (state !== "incerto" || !pending.current || lock.current) return;
    void decide();
  };
  const action = selected === "AUTORIZADA" ? "autorização" : "recusa";

  const propostaVisivel = ["pronta", "incerto", "conflito", "concluida"].includes(state) ? proposal : null;
  const tema = propostaVisivel?.temaPublicado;
  const logoUrl = logo?.proposta === propostaVisivel ? logo.url : undefined;
  const marca = marcaPublicada(tema?.temLogo && !logoUrl ? null : tema, logoUrl);
  const estilo = brandStyle(marca);

  return <main style={estilo} className="min-h-dvh bg-app-bg text-ink">
    <PropostaHeader marca={marca} onBrandFailure={() => setLogo(undefined)} />
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
      {state === "carregando" && <PropostaEstado tipo="carregando" />}
      {state === "indisponivel" && <PropostaEstado tipo="indisponivel" />}
      {state === "erro" && <PropostaEstado tipo="erro" onRetry={() => setRetry(value => value + 1)} />}
      {proposal && (state === "pronta" || state === "incerto" || state === "conflito") && <PropostaConsulta proposta={proposal} busy={busy} state={state} onChoose={choose} onRetryDecision={retryDecision} />}
      {proposal && state === "concluida" && result && <PropostaResultado proposta={proposal} resultado={result} />}
      <p className="text-sm leading-6 text-muted">A decisão por link não cria uma conta no Korus nem comprova identidade pessoal.</p>
    </div>
    <Dialog open={confirmOpen} onOpenChange={open => { if (!busy) setConfirmOpen(open); }}>
      <DialogContent style={estilo} onEscapeKeyDown={event => { if (busy) event.preventDefault(); }} onPointerDownOutside={event => { if (busy) event.preventDefault(); }}>
        <DialogHeader><DialogTitle>Confirmar {action} da versão {proposal?.numeroVersao}</DialogTitle><DialogDescription>Esta ação registra sua {action} da proposta apresentada, versão {proposal?.numeroVersao}.</DialogDescription></DialogHeader>
        <DialogBody><p className="text-sm">Valor total: {proposal ? formatarMoedaBRL(proposal.valorTotal) : ""}</p></DialogBody>
        <DialogFooter><Button variant="secondary" disabled={busy} onClick={() => setConfirmOpen(false)}>Cancelar</Button><Button loading={busy} onClick={decide}>Confirmar {action}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </main>;
}
