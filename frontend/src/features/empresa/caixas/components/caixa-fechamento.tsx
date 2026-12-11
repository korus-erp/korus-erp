import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MoneyInput } from "@/components/ui/money-input";
import { useFeedbackState } from "@/components/ui/use-feedback-state";
import { moedaParaDecimal } from "@/lib/moeda";
import { gerarUuid } from "@/lib/uuid";
import { formatarSaldo, meios, meiosPagamento, rotuloCaixa, type Contagens, type FechamentoCaixa, type MeioPagamento } from "../model/caixa";
import { caixaUrl, ErroCaixa, solicitarCaixa } from "../services/caixas-http";

export function CaixaFechamento({ filialId, filialNome, caixaId, onCancelar, onSucesso, onConsultar }: {
  filialId: string;
  filialNome: string;
  caixaId: string;
  onCancelar: () => void;
  onSucesso: (fechamento: FechamentoCaixa) => void;
  onConsultar: () => void;
}) {
  const baseId = useId();
  const [valores, setValores] = useState<Contagens>({ DINHEIRO: "", PIX: "", CARTAO_DEBITO: "", CARTAO_CREDITO: "" });
  const [invalidos, setInvalidos] = useState<MeioPagamento[]>([]);
  const [revisao, setRevisao] = useState<Contagens>();
  const [enviando, setEnviando] = useState(false);
  const [incerto, setIncerto] = useState(false);
  const [indisponivel, setIndisponivel] = useState(false);
  const [erro, setErro] = useFeedbackState<string | undefined>(undefined, "error");
  const campos = useRef<Partial<Record<MeioPagamento, HTMLInputElement>>>({});
  const voltarAoDetalhe = useRef<HTMLButtonElement>(null);
  const envio = useRef(false);
  const tentativa = useRef<{ dados: string; chave: string } | undefined>(undefined);

  useEffect(() => { campos.current.DINHEIRO?.focus(); }, []);

  function revisar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (envio.current || indisponivel) return;
    const contagens = { ...valores };
    const erros = meios.filter(meio => {
      const valor = moedaParaDecimal(valores[meio]);
      if (valor.estado !== "valido") return true;
      contagens[meio] = valor.decimal;
      return false;
    });
    setInvalidos(erros);
    if (erros.length) {
      campos.current[erros[0]]?.focus();
      return;
    }
    setErro(undefined);
    setRevisao(contagens);
  }

  async function confirmar() {
    if (envio.current || !revisao) return;
    envio.current = true;
    setEnviando(true);
    setErro(undefined);
    let fechamento: FechamentoCaixa | undefined;
    try {
      const dados = JSON.stringify(revisao);
      if (tentativa.current?.dados !== dados) tentativa.current = { dados, chave: gerarUuid() };
      const resultado = await solicitarCaixa<{ fechamento: FechamentoCaixa }>(caixaUrl(filialId, `/${caixaId}/fechamento`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chaveIdempotencia: tentativa.current.chave, contagens: revisao }),
      });
      fechamento = resultado.fechamento;
    } catch (error) {
      const status = error instanceof ErroCaixa ? error.status : undefined;
      if (status && [401, 403, 404, 409].includes(status)) {
        setIndisponivel(true);
        setIncerto(false);
        setErro("Não foi possível fechar este caixa. Volte ao detalhe para consultar a situação atual.");
        onConsultar();
      } else if (status === 400) {
        setIncerto(false);
        setErro("Confira as quatro contagens antes de enviar novamente.");
      } else {
        setIncerto(true);
        setErro("Não foi possível confirmar o resultado. Para tentar novamente, reenvie as mesmas contagens.");
      }
    } finally {
      envio.current = false;
      setEnviando(false);
      setRevisao(undefined);
    }
    if (fechamento) onSucesso(fechamento);
  }

  const identificacao = `${rotuloCaixa(caixaId)} · ${filialNome}`;
  return <Card className="min-w-0 space-y-4 p-4 sm:p-6">
    <header className="space-y-2">
      <h2 className="text-xl font-semibold">Conferência por meio de pagamento</h2>
      <p className="text-sm text-muted">{identificacao}</p>
      <p className="text-sm text-muted">Preencha os quatro meios. Quando não houver valor, informe R$ 0,00.</p>
    </header>
    <form onSubmit={revisar} aria-busy={enviando} noValidate>
      <fieldset className="space-y-4" disabled={enviando}>
        {meios.map(meio => {
          const id = `${baseId}-${meio}`;
          const invalido = invalidos.includes(meio);
          return <div key={meio} className="space-y-1">
            <label htmlFor={id} className="text-sm font-medium">{meiosPagamento[meio]}</label>
            <MoneyInput ref={campo => { if (campo) campos.current[meio] = campo; }}
              id={id} required value={valores[meio]} readOnly={incerto || indisponivel}
              aria-invalid={invalido} aria-describedby={invalido ? `${id}-erro` : undefined}
              onChange={valor => {
                setValores(anterior => ({ ...anterior, [meio]: valor }));
                setInvalidos(anterior => anterior.filter(item => item !== meio));
              }} />
            {invalido && <p id={`${id}-erro`} className="text-sm text-danger">Informe um valor válido, mesmo que seja zero.</p>}
          </div>;
        })}
        {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        <div className="flex flex-wrap gap-3">
          <Button ref={voltarAoDetalhe} type="button" variant="secondary" className="min-h-11" onClick={() => {
            if (incerto) onConsultar();
            onCancelar();
          }}>Voltar ao detalhe</Button>
          <Button type="submit" className="min-h-11" disabled={indisponivel}>Revisar fechamento</Button>
        </div>
      </fieldset>
    </form>
    <Dialog open={!!revisao} onOpenChange={open => { if (!open && !envio.current) setRevisao(undefined); }}>
      <DialogContent aria-busy={enviando} onCloseAutoFocus={event => {
        if (indisponivel && voltarAoDetalhe.current) {
          event.preventDefault();
          voltarAoDetalhe.current.focus();
        }
      }}>
        <DialogHeader>
          <DialogTitle>Confirmar fechamento</DialogTitle>
          <DialogDescription>{identificacao}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <p className="rounded-control bg-subtle p-4 text-sm">Esta ação é irreversível. Depois de fechar, o caixa não aceitará fundos, sangrias ou recebimentos.</p>
          <dl className="space-y-2 text-sm">{revisao && meios.map(meio => <div key={meio} className="flex flex-wrap justify-between gap-2">
            <dt>{meiosPagamento[meio]}</dt>
            <dd className="font-semibold">{formatarSaldo(revisao[meio])}</dd>
          </div>)}</dl>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" disabled={enviando} onClick={() => setRevisao(undefined)}>Voltar e editar</Button>
          <Button variant="destructive" loading={enviando} onClick={() => void confirmar()}>{enviando ? "Fechando caixa…" : "Confirmar fechamento"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </Card>;
}
