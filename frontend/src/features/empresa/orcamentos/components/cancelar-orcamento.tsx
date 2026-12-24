import { useRef, useState } from "react";
import { gerarUuid } from "@/lib/uuid";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  identificacao,
  reais,
  type Detalhe,
  type Documento,
} from "../model/orcamento";
import { ErroOrcamento, mensagem, type Api } from "../services/orcamentos-http";

export function CancelarOrcamento({
  api,
  alvo,
  bloqueado,
  cancelado,
}: {
  api: Api;
  alvo: Detalhe | Documento;
  bloqueado: boolean;
  cancelado: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [conflito, setConflito] = useState(false);
  const [atualizado, setAtualizado] = useState<Detalhe | Documento>();
  const proposta = atualizado ?? alvo;
  const chave = useRef<string | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const motivo = texto.normalize("NFC").trim();
  const longo = Array.from(motivo).length > 500;
  const invalido = !motivo || longo || conflito || !proposta.podeCancelar;

  function abrir(aberto: boolean) {
    if (ocupado) return;
    setAberto(aberto);
    if (!aberto) {
      setTexto("");
      setErro("");
      setConflito(false);
      setAtualizado(undefined);
      chave.current = null;
    }
  }

  async function conferir() {
    setOcupado(true);
    try {
      const atual = await api.consultar(alvo.id);
      setAtualizado(atual);
      setConflito(false);
      setErro(
        atual.podeCancelar ? "" : "Esta versão não permite cancelamento.",
      );
      chave.current = null;
    } catch (e) {
      setErro(mensagem(e));
    } finally {
      setOcupado(false);
    }
  }

  async function confirmar() {
    if (ocupado || invalido) return;
    setOcupado(true);
    setErro("");
    try {
      chave.current ??= gerarUuid();
      await api.cancelar(proposta, chave.current, motivo);
      cancelado();
    } catch (e) {
      if (e instanceof ErroOrcamento && e.status === 409) {
        setConflito(true);
        setErro(
          "O orçamento mudou. Confira a versão atual antes de confirmar novamente.",
        );
      } else setErro(mensagem(e));
      setOcupado(false);
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={abrir}>
      <DialogTrigger asChild>
        <Button variant="destructive" disabled={bloqueado}>
          Cancelar orçamento
        </Button>
      </DialogTrigger>
      <DialogContent
        closeDisabled={ocupado}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          campo.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Cancelar {alvo.numero}?</DialogTitle>
          <DialogDescription>
            O cancelamento é definitivo e encerra a negociação
            {proposta.revisaoAtiva ? " e a revisão em andamento" : ""}. O
            histórico ficará disponível apenas para consulta, sem edição, nova
            emissão ou conversão em venda.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {atualizado && (
            <section
              className="mb-4 space-y-1 rounded-card bg-subtle p-3 text-sm [overflow-wrap:anywhere]"
              aria-live="polite"
            >
              <h3 className="font-semibold">
                {"versaoComercial" in atualizado
                  ? "Versão comercial " + atualizado.versaoComercial
                  : "Rascunho"}
                {" · "}
                {atualizado.estado} · {reais(atualizado.total)}
              </h3>
              <p>
                {identificacao(atualizado.cliente, atualizado.clienteVinculado)}
              </p>
              <ul>
                {atualizado.itens.map((item, index) => (
                  <li key={index}>
                    {item.quantidade} × {item.nome} ·{" "}
                    {reais(item.precoUnitario)} por unidade
                  </li>
                ))}
              </ul>
              <p>Frete estimado · {reais(atualizado.frete)}</p>
              <p>{atualizado.observacoes}</p>
            </section>
          )}
          <Label htmlFor="motivo-cancelamento">
            Justificativa do cancelamento
          </Label>
          <Textarea
            id="motivo-cancelamento"
            ref={campo}
            required
            disabled={ocupado}
            value={texto}
            aria-invalid={longo}
            aria-describedby="limite-cancelamento"
            onChange={(event) => {
              chave.current = null;
              setTexto(event.target.value);
            }}
          />
          <p
            id="limite-cancelamento"
            className={longo ? "text-sm text-danger" : "text-sm text-muted"}
          >
            Informe de 1 a 500 caracteres, sem dados pessoais.
          </p>
          {erro && (
            <p role="alert" className="text-danger">
              {erro}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button
            variant="secondary"
            disabled={ocupado}
            onClick={() => abrir(false)}
          >
            Voltar
          </Button>
          {conflito && (
            <Button loading={ocupado} onClick={conferir}>
              Conferir versão atual
            </Button>
          )}
          <Button
            variant="destructive"
            disabled={invalido}
            loading={ocupado}
            onClick={confirmar}
          >
            Confirmar cancelamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
