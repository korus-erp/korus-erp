"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogContent } from "@/components/ui/dialog";
import { MoneyInput } from "@/components/ui/money-input";
import { Textarea } from "@/components/ui/textarea";
import { useFeedbackState } from "@/components/ui/use-feedback-state";
import { formatarMoedaBRL, moedaParaDecimal } from "@/lib/moeda";
import { gerarUuid } from "@/lib/uuid";
import { type OperacaoCaixa, formatarSaldo, rotuloCaixa, tituloOperacao } from "../model/caixa";
import { caixaUrl, ErroCaixa, solicitarCaixa } from "../services/caixas-http";

export function CaixaOperacao({ operacao, filialId, filialNome, caixaId, saldo, onAtualizarSaldo, onCancelar, onSucesso, onBusy }: {
  operacao: OperacaoCaixa;
  filialId: string;
  filialNome: string;
  caixaId?: string;
  saldo?: string | null;
  onAtualizarSaldo: () => void;
  onCancelar: () => void;
  onSucesso: (id?: string) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [valor, setValor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useFeedbackState<string | undefined>(undefined, "error");
  const [campoInvalido, setCampoInvalido] = useState<"valor" | "motivo">();
  const [revisao, setRevisao] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [resultadoIncerto, setResultadoIncerto] = useState(false);
  const enviandoRef = useRef(false);
  const tentativa = useRef<{ dados: string; chave: string } | null>(null);
  const valorRef = useRef<HTMLInputElement>(null);
  const motivoRef = useRef<HTMLTextAreaElement>(null);
  const prefixo = useId();
  const abertura = operacao === "abertura";
  const sangria = operacao === "sangrias";
  const analise = moedaParaDecimal(valor);
  const decimal = abertura && analise.estado === "vazio" ? "0.00" : analise.estado === "valido" ? analise.decimal : null;
  const exigeMotivo = !abertura || (decimal !== null && decimal !== "0.00");

  useEffect(() => { valorRef.current?.focus(); }, []);

  function validar() {
    if (!decimal || (!abertura && decimal === "0.00")) {
      setCampoInvalido("valor");
      setErro(abertura ? "Informe um fundo inicial válido." : "Informe um valor maior que zero.");
      valorRef.current?.focus();
      return false;
    }
    if (exigeMotivo && !motivo.trim()) {
      setCampoInvalido("motivo");
      setErro("Informe o motivo.");
      motivoRef.current?.focus();
      return false;
    }
    return true;
  }

  async function enviar() {
    if (enviandoRef.current || !decimal) return;
    enviandoRef.current = true;
    setEnviando(true);
    onBusy(true);
    setErro(undefined);
    setCampoInvalido(undefined);
    const campos = abertura ? { fundoInicial: decimal, ...(exigeMotivo ? { motivoFundoInicial: motivo.trim() } : {}) } :
      { valor: decimal, motivo: motivo.trim() };
    const dados = JSON.stringify(campos);
    let resultado: { caixa?: { id: string } } | undefined;
    try {
      if (tentativa.current?.dados !== dados) tentativa.current = { dados, chave: gerarUuid() };
      const path = abertura ? "" : `/${caixaId}/${operacao}`;
      resultado = await solicitarCaixa<{ caixa?: { id: string } }>(caixaUrl(filialId, path), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...campos, chaveIdempotencia: tentativa.current.chave }),
      });
    } catch (error) {
      if (error instanceof ErroCaixa && error.code === "SALDO_INSUFICIENTE") {
        setResultadoIncerto(false);
        setCampoInvalido("valor");
        setErro("O valor supera o saldo disponível em dinheiro. Ajuste o valor e revise a sangria novamente.");
        onAtualizarSaldo();
      } else if (error instanceof ErroCaixa && [401, 403, 404, 409].includes(error.status)) {
        setErro("A operação não está disponível para este caixa ou para a sessão atual.");
        onAtualizarSaldo();
      } else if (error instanceof ErroCaixa && error.status === 400) {
        setErro("Confira o valor e o motivo antes de enviar novamente.");
      } else {
        setResultadoIncerto(true);
        setErro("Não foi possível confirmar o registro. Para consultar o resultado da tentativa, envie novamente com os mesmos dados.");
      }
      setRevisao(false);
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
      onBusy(false);
    }
    if (resultado) onSucesso(resultado.caixa?.id);
  }

  function preparar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (enviandoRef.current || !validar()) return;
    if (sangria) setRevisao(true);
    else void enviar();
  }

  return <Card className="min-w-0 space-y-4 p-4 sm:p-6">
    <div>
      <h2 className="text-xl font-semibold">{tituloOperacao[operacao]}</h2>
      <p className="mt-1 text-sm text-muted">{caixaId ? `${rotuloCaixa(caixaId)} · ${filialNome}` : filialNome}</p>
    </div>
    {sangria && saldo !== undefined && saldo !== null && <div className="rounded-control border border-line bg-subtle p-4">
      <p className="text-sm text-muted">Saldo disponível em dinheiro</p>
      <p className="text-xl font-semibold">{formatarSaldo(saldo)}</p>
    </div>}
    <form onSubmit={preparar} aria-busy={enviando}>
      <fieldset className="space-y-4" disabled={enviando}>
        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor={prefixo + "-valor"}>{abertura ? "Fundo inicial (opcional)" : "Valor em dinheiro"}</label>
          <MoneyInput ref={valorRef} id={prefixo + "-valor"} value={valor} onChange={setValor}
            readOnly={resultadoIncerto}
            aria-invalid={campoInvalido === "valor"} aria-describedby={prefixo + "-ajuda" + (campoInvalido === "valor" ? " " + prefixo + "-erro" : "")} />
          <p id={prefixo + "-ajuda"} className="text-xs text-muted">{abertura ? "Deixe vazio ou informe zero para abrir sem fundo." : "Informe um valor maior que zero."}</p>
        </div>
        {(!abertura || exigeMotivo) && <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor={prefixo + "-motivo"}>{abertura ? "Motivo do fundo inicial" : "Motivo (obrigatório)"}</label>
          <Textarea ref={motivoRef} id={prefixo + "-motivo"} rows={2} maxLength={500} value={motivo}
            readOnly={resultadoIncerto}
            onChange={event => setMotivo(event.target.value)} aria-invalid={campoInvalido === "motivo"}
            aria-describedby={campoInvalido === "motivo" ? prefixo + "-erro" : undefined} />
        </div>}
        {erro && <p id={prefixo + "-erro"} role="alert" className="text-sm text-danger">{erro}</p>}
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="secondary" className="min-h-11" onClick={onCancelar}>Cancelar</Button>
          <Button type="submit" className="min-h-11" loading={enviando}>{enviando ? "Registrando…" : sangria ? "Revisar sangria" : abertura ? "Confirmar abertura" : "Registrar fundo"}</Button>
        </div>
      </fieldset>
    </form>

    <Dialog open={revisao} onOpenChange={open => { if (!enviandoRef.current) setRevisao(open); }}>
      <DialogContent onCloseAutoFocus={event => {
        if (campoInvalido === "valor") {
          event.preventDefault();
          valorRef.current?.focus();
        }
      }}>
        <DialogHeader>
          <DialogTitle>Confirmar sangria</DialogTitle>
          <DialogDescription>{caixaId && rotuloCaixa(caixaId)} · {filialNome}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-2 text-sm">
          <p>Esta operação registra uma retirada de <strong>{decimal && formatarMoedaBRL(decimal)}</strong> em dinheiro.</p>
          <p className="[overflow-wrap:anywhere]">Motivo: {motivo}</p>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" disabled={enviando} onClick={() => setRevisao(false)}>Voltar e editar</Button>
          <Button type="button" variant="destructive" loading={enviando} onClick={() => void enviar()}>{enviando ? "Registrando…" : "Confirmar sangria"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </Card>;
}
