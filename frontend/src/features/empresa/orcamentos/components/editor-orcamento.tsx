import { useEffect, useRef, useState } from "react";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { gerarUuid } from "@/lib/uuid";
import {
  calcularPrevia,
  disponibilidade,
  identificacao,
  incluir,
  linha,
  quantidadeValida,
  reais,
  type Detalhe,
  type Item,
} from "../model/orcamento";
import { ErroOrcamento, mensagem, type Api } from "../services/orcamentos-http";
import { SeletorProdutos } from "./seletor-produtos";
import { SeletorCliente } from "./seletor-cliente";

function Itens({
  itens,
  alterar,
}: {
  itens: Item[];
  alterar: (itens: Item[]) => void;
}) {
  if (!itens.length)
    return (
      <p className="py-3 text-sm text-muted">
        Adicione pelo menos um produto para salvar.
      </p>
    );
  return (
    <Table>
      <TableCaption className="sr-only">Produtos da proposta</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Produto</TableHead>
          <TableHead>Unitário</TableHead>
          <TableHead>Quantidade</TableHead>
          <TableHead>Total</TableHead>
          <TableHead mobileRole="actions" className="text-right">
            Ações
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {itens.map((i) => {
          const total = linha(i);
          const status = disponibilidade(i);
          const statusId = status ? "disponibilidade-" + i.produtoId : undefined;
          return (
            <TableRow key={i.produtoId}>
              <TableCell>{i.nome}</TableCell>
              <TableCell>{reais(i.precoUnitario)}</TableCell>
              <TableCell>
                <Input
                  aria-label={"Quantidade de " + i.nome}
                  className="max-w-36"
                  inputMode="numeric"
                  maxLength={10}
                  aria-invalid={!quantidadeValida(i.quantidade)}
                  aria-describedby={[statusId, !quantidadeValida(i.quantidade) && "erro-quantidade"].filter(Boolean).join(" ") || undefined}
                  value={i.quantidade || ""}
                  onChange={(e) => {
                    const valor = e.target.value;
                    if (/^\d*$/.test(valor))
                      alterar(
                        itens.map((j) =>
                          j === i ? { ...j, quantidade: Number(valor) } : j,
                        ),
                      );
                  }}
                />
                {status && (
                  <p id={statusId} aria-live="polite" className="mt-1 max-w-44 text-xs text-muted">
                    {status}
                  </p>
                )}
              </TableCell>
              <TableCell className="break-words tabular-nums">
                {total === null ? "Quantidade inválida" : reais(total)}
              </TableCell>
              <TableCell className="text-right">
                <Button
                  variant="secondary"
                  aria-label={"Remover " + i.nome}
                  onClick={() => alterar(itens.filter((j) => j !== i))}
                >
                  Remover
                </Button>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

type Props = {
  api: Api;
  inicial: Detalhe | null;
  fechar: () => void;
  concluir: (d: Detalhe) => void;
};
type Descarte = "sair" | "voltar" | "substituir";

export function EditorOrcamento({ api, inicial, fechar, concluir }: Props) {
  const [atual, setAtual] = useState(inicial);
  const [escolha, setEscolha] = useState<Detalhe["cliente"]>();
  const [itens, setItens] = useState<Item[]>(inicial?.itens ?? []);
  const [frete, setFrete] = useState(
    inicial?.frete.replace(".", ",") ?? "0,00",
  );
  const [texto, setTexto] = useState(inicial?.observacoes ?? "");
  const [pendente, setPendente] = useState(false);
  const [descarte, setDescarte] = useState<Descarte | null>(null);
  const voltando = useRef(false);
  const continuar = useRef<HTMLButtonElement>(null);
  const avisoDescarte = useRef<HTMLDivElement>(null);
  const observacoes = useRef<HTMLTextAreaElement>(null);
  const focoAnterior = useRef<HTMLElement | null>(null);
  const [erro, setErro] = useState("");
  const [conflito, setConflito] = useState(false);
  const [revisao, setRevisao] = useState<Detalhe>();
  const [ocupado, setOcupado] = useState(false);
  const chave = useRef<string | null>(null);
  const { subtotal, decimal, total } = calcularPrevia(itens, frete);
  const longo = Array.from(texto.normalize("NFC")).length > 2000;

  useEffect(() => {
    if (descarte) continuar.current?.focus();
  }, [descarte]);

  function pedirDescarte(acao: Descarte) {
    const foco = document.activeElement;
    if (foco instanceof HTMLElement && !avisoDescarte.current?.contains(foco))
      focoAnterior.current = foco;
    setDescarte(acao);
  }

  function continuarEditando() {
    setDescarte(null);
    focoAnterior.current?.focus();
  }

  useEffect(() => {
    if (!pendente) return;
    function avisar(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    const url = window.location.href;
    const estado = window.history.state;
    // O App Router pode trocar de tela sem descarregar o documento.
    function voltar(event: PopStateEvent) {
      if (voltando.current || window.location.href === url) return;
      event.stopImmediatePropagation();
      window.history.pushState(estado, "", url);
      if (!ocupado) pedirDescarte("voltar");
    }
    window.addEventListener("beforeunload", avisar);
    window.addEventListener("popstate", voltar, true);
    return () => {
      window.removeEventListener("beforeunload", avisar);
      window.removeEventListener("popstate", voltar, true);
    };
  }, [pendente, ocupado]);

  function alterar() {
    setPendente(true);
    chave.current = null;
    setErro("");
  }
  function atualizar(novos: Item[]) {
    alterar();
    setItens(novos);
  }
  function sair() {
    if (ocupado) return;
    if (pendente) pedirDescarte("sair");
    else fechar();
  }
  async function salvar() {
    if (ocupado || !decimal || !itens.length || total === null || longo) return;
    setOcupado(true);
    setDescarte(null);
    setErro("");
    chave.current ??= gerarUuid();
    try {
      concluir(await api.salvar(atual, chave.current, itens, decimal, texto, escolha === null ? null : escolha?.id));
    } catch (e) {
      setErro(mensagem(e));
      setConflito(e instanceof ErroOrcamento && e.status === 409);
    } finally {
      setOcupado(false);
    }
  }
  async function revisar() {
    if (!atual) return;
    setOcupado(true);
    try {
      setRevisao(await api.consultar(atual.id));
    } catch (e) {
      setErro(mensagem(e));
    } finally {
      setOcupado(false);
    }
  }
  function aplicar(d: Detalhe) {
    setDescarte(null);
    setAtual(d);
    setEscolha(undefined);
    setItens(d.itens);
    setFrete(d.frete.replace(".", ","));
    setTexto(d.observacoes ?? "");
    chave.current = null;
    setPendente(false);
    setRevisao(undefined);
    setConflito(false);
    setErro("");
    observacoes.current?.focus();
  }
  return (
    <Dialog
      open
      onOpenChange={(aberto) => {
        if (!aberto) {
          if (descarte) continuarEditando();
          else sair();
        }
      }}
    >
      <DialogContent className="max-w-4xl" closeDisabled={ocupado}>
        <DialogHeader>
          <DialogTitle>{atual ? atual.numero : "Novo orçamento"}</DialogTitle>
          <DialogDescription>
            {atual
              ? "Vendedor original · " +
                (atual.vendedor ?? "Indisponível") +
                ". "
              : ""}
            Rascunho sem reserva de estoque ou cobrança.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <fieldset disabled={ocupado} className="min-w-0 space-y-5">
            <SeletorCliente
              contexto={api.contextoClientes}
              cliente={escolha === undefined ? atual?.cliente ?? null : escolha}
              vinculado={escolha === undefined ? !!atual?.clienteVinculado : !!escolha}
              escolher={(cliente) => {
                alterar();
                setEscolha(cliente);
              }}
            />
            <SeletorProdutos
              api={api}
              adicionar={(p) => {
                const captura = atual?.itens.find((i) => i.produtoId === p.produtoId);
                const novos = incluir(itens, captura
                  ? { ...p, nome: captura.nome, precoUnitario: captura.precoUnitario, referencia: captura.referencia }
                  : p);
                if (novos) atualizar(novos);
                else
                  setErro(
                    "O limite é de 200 produtos e 2.147.483.647 unidades por produto.",
                  );
              }}
            />
            <section className="space-y-2">
              <h3 className="font-semibold" aria-live="polite">
                Produtos da proposta ({itens.length}/200)
              </h3>
              <Itens itens={itens} alterar={atualizar} />
              {!itens.every((i) => quantidadeValida(i.quantidade)) && (
                <p id="erro-quantidade" role="alert" className="text-danger">
                  Use quantidades inteiras entre 1 e 2.147.483.647.
                </p>
              )}
            </section>
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="observacoes">Observações para o cliente</Label>
                <Textarea
                  ref={observacoes}
                  id="observacoes"
                  rows={5}
                  value={texto}
                  aria-invalid={longo}
                  aria-describedby={longo ? "aviso-pdf erro-texto" : "aviso-pdf"}
                  onChange={(e) => {
                    alterar();
                    setTexto(e.target.value);
                  }}
                />
                <p id="aviso-pdf" className="text-xs text-muted">
                  O texto aparecerá integralmente no PDF. Até 2.000 caracteres.
                </p>
                {longo && (
                  <p id="erro-texto" role="alert" className="text-danger">
                    Reduza o texto para até 2.000 caracteres.
                  </p>
                )}
              </div>
              <div className="space-y-3 rounded-card bg-subtle p-4 text-sm tabular-nums">
                <div className="flex flex-wrap justify-between gap-2">
                  Subtotal{" "}
                  <span>{subtotal === null ? "—" : reais(subtotal)}</span>
                </div>
                <Label htmlFor="frete">Frete estimado (R$)</Label>
                <Input
                  id="frete"
                  inputMode="decimal"
                  value={frete}
                  aria-invalid={!decimal}
                  aria-describedby={!decimal ? "erro-frete" : undefined}
                  onChange={(e) => {
                    alterar();
                    setFrete(e.target.value);
                  }}
                />
                {!decimal && (
                  <p id="erro-frete" role="alert" className="text-danger">
                    Informe um valor de R$ 0,00 a R$ 999.999.999,99.
                  </p>
                )}
                <div
                  aria-live="polite"
                  className="flex flex-wrap justify-between gap-2 border-t border-line pt-3 text-base font-semibold"
                >
                  Total{" "}
                  <span className="break-all">
                    {total === null ? "—" : reais(total)}
                  </span>
                </div>
              </div>
            </div>
            {erro && (
              <p role="alert" className="text-sm text-danger">
                {erro}
              </p>
            )}
            {conflito && atual && !revisao && (
              <Button variant="secondary" onClick={revisar}>
                Revisar versão salva
              </Button>
            )}
            {revisao && (
              <section className="space-y-2 rounded-card border border-line p-4 text-sm">
                <h3 className="font-semibold">
                  Versão salva · {revisao.versao}
                </h3>
                <p>{identificacao(revisao.cliente, revisao.clienteVinculado)}</p>
                <ul>
                  {revisao.itens.map((i) => (
                    <li key={i.produtoId}>
                      {i.quantidade} × {i.nome} · {reais(i.precoUnitario)}
                    </li>
                  ))}
                </ul>
                <p>
                  Frete {reais(revisao.frete)} · Total {reais(revisao.total)}
                </p>
                <p className="whitespace-pre-wrap break-words">
                  {revisao.observacoes}
                </p>
                <Button variant="secondary" onClick={() => pedirDescarte("substituir")}>
                  Substituir minha edição pela versão salva
                </Button>
              </section>
            )}
          </fieldset>
        </DialogBody>
        <DialogFooter>
          {descarte && (
            <div ref={avisoDescarte} className="w-full space-y-2 rounded-card border border-line bg-subtle p-3">
              <p role="alert" className="text-sm">
                As alterações deste orçamento não foram salvas.
                {descarte === "substituir"
                  ? " Ao carregar a versão salva, sua edição será descartada."
                  : " Ao sair, sua edição será descartada."}
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button ref={continuar} variant="secondary" onClick={continuarEditando}>
                  Continuar editando
                </Button>
                <Button
                  variant="destructive"
                  disabled={ocupado}
                  onClick={() => {
                    if (descarte === "substituir") {
                      if (revisao) aplicar(revisao);
                      return;
                    }
                    fechar();
                    if (descarte === "voltar") {
                      voltando.current = true;
                      window.history.back();
                    }
                  }}
                >
                  {descarte === "substituir"
                    ? "Descartar e carregar versão salva"
                    : "Descartar e sair"}
                </Button>
              </div>
            </div>
          )}
          <Button variant="ghost" disabled={ocupado} onClick={sair}>
            Voltar à lista
          </Button>
          <Button
            loading={ocupado}
            disabled={!pendente || !itens.length || total === null || longo}
            onClick={salvar}
          >
            Salvar rascunho
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
