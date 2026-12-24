import { PreviaOrcamento } from "./previa-orcamento";
import { CancelarOrcamento } from "./cancelar-orcamento";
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
  atualizarSaldos,
  calcularPrevia,
  conservarEscolhasRevisadas,
  disponibilidade,
  identificacao,
  incluir,
  linha,
  prepararPrecos,
  quantidadeValida,
  reais,
  type Detalhe, type Documento,
  type EscolhaPreco,
  type Item,
} from "../model/orcamento";
import { ErroOrcamento, mensagem, type Api } from "../services/orcamentos-http";
import { SeletorProdutos } from "./seletor-produtos";
import { SeletorCliente } from "./seletor-cliente";
import { PrecoDoItem } from "./preco-do-item";

function Itens({
  itens,
  linhas,
  novosIndisponiveis,
  podeAutorizar,
  escolher,
  alterar,
  remover,
}: {
  itens: Item[];
  linhas: ReturnType<typeof prepararPrecos>["linhas"];
  novosIndisponiveis: Set<string>;
  podeAutorizar: boolean;
  escolher: (produtoId: string, escolha: EscolhaPreco) => void;
  alterar: (itens: Item[]) => void;
  remover: (item: Item) => void;
}) {
  if (!itens.length)
    return (
      <p className="py-3 text-sm text-muted">
        Adicione pelo menos um produto para salvar.
      </p>
    );
  return (
    <Table className="min-w-0">
      <TableCaption className="sr-only">Produtos da proposta</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Produto</TableHead>
          <TableHead mobileFullWidth>Unitário</TableHead>
          <TableHead>Quantidade</TableHead>
          <TableHead>Total</TableHead>
          <TableHead mobileRole="actions" className="text-right">
            Ações
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {linhas.map(({ item: i, paraSalvar, comparacao, mudou, preservar }) => {
          const total = linha(paraSalvar);
          const status = disponibilidade(i);
          const statusId = status ? "disponibilidade-" + i.produtoId : undefined;
          return (
            <TableRow key={i.produtoId}>
              <TableCell className="[overflow-wrap:anywhere]">{i.nome}</TableCell>
              <TableCell>
                <PrecoDoItem
                  item={i}
                  comparacao={comparacao}
                  novoIndisponivel={novosIndisponiveis.has(i.produtoId)}
                  mudou={mudou}
                  escolha={preservar ? "ANTERIOR" : "VIGENTE"}
                  podeAutorizar={podeAutorizar}
                  escolher={(escolha) => escolher(i.produtoId, escolha)}
                />
              </TableCell>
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
                  onClick={() => remover(i)}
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
  cancelado: () => void;
  api: Api;
  inicial: Detalhe | null;
  fechar: () => void;
  exibir: (d: Documento) => void;
  concluir: (d: Detalhe) => void;
};
type Descarte = "sair" | "voltar" | "substituir";

export function EditorOrcamento({ api, inicial, fechar, concluir, exibir, cancelado }: Props) {
  const [atual, setAtual] = useState(inicial);
  const [validade, setValidade] = useState(inicial?.janelaValidade?.sugerida ?? "");
  const [confirmando, setConfirmando] = useState(false);
  const confirmar = useRef<HTMLButtonElement>(null);
  const chaveEmissao = useRef<string | null>(null);
  useEffect(() => {
    if (confirmando) confirmar.current?.focus();
  }, [confirmando]);
  const [escolha, setEscolha] = useState<Detalhe["cliente"]>();
  const [itens, setItens] = useState<Item[]>(inicial?.itens ?? []);
  const [escolhas, setEscolhas] = useState<Record<string, EscolhaPreco>>({});
  const [novosIndisponiveis, setNovosIndisponiveis] = useState(new Set<string>());
  const [justificativa, setJustificativa] = useState("");
  const [frete, setFrete] = useState(
    inicial?.frete.replace(".", ",") ?? "0,00",
  );
  const [texto, setTexto] = useState(inicial?.observacoes ?? "");
  const [edicaoPendente, setPendente] = useState(false);
  const pendente = edicaoPendente || validade !== (atual?.janelaValidade?.sugerida ?? "");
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
  const { linhas, itensCalculados, elegiveis, mudou, preservando, precisaJustificar } =
    prepararPrecos(itens, atual?.conferenciaPrecos, escolhas, validade);
  const justificativaValida = !precisaJustificar || (
    !!atual?.conferenciaPrecos?.podeAutorizarExcecao &&
    !!justificativa.trim() && Array.from(justificativa.normalize("NFC").trim()).length <= 500
  );
  const erroJustificativa = precisaJustificar && !!justificativa && !justificativaValida;
  const produtoIndisponivel = itens.some((item) => novosIndisponiveis.has(item.produtoId));
  const { subtotal, decimal, total } = calcularPrevia(itensCalculados, frete);
  const longo = Array.from(texto.normalize("NFC")).length > 2000;

  const alterado = atual && (escolha !== undefined || decimal !== atual.frete ||
    texto !== (atual.observacoes ?? "") || itens.length !== atual.itens.length ||
    itens.some((i, n) => i.produtoId !== atual.itens[n]?.produtoId || i.quantidade !== atual.itens[n]?.quantidade));
  const janela = atual?.janelaValidade;
  const bloqueio = alterado ? "Salve as alterações e reabra a proposta para emitir."
    : atual?.clienteVinculado && !atual.cliente ? "Remova o vínculo e salve ou recupere o acesso ao cliente para emitir."
    : itens.some(i => i.catalogoVigente === false) ? "Remova ou substitua os produtos excluídos antes de emitir."
    : null;
  const validadeInvalida = !!janela && (!validade || validade < janela.minima || validade > janela.maxima);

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
    chaveEmissao.current = null;
    setPendente(true);
    chave.current = null;
    setErro("");
  }
  function atualizar(novos: Item[]) {
    alterar();
    setItens(novos);
  }
  function removerItem(item: Item) {
    const novasEscolhas = { ...escolhas };
    delete novasEscolhas[item.produtoId];
    setEscolhas(novasEscolhas);
    atualizar(itens.filter((i) => i !== item));
  }
  function sair() {
    if (ocupado) return;
    if (confirmando) return setConfirmando(false);
    if (pendente) pedirDescarte("sair");
    else fechar();
  }
  async function emitir() {
    if (ocupado || !atual || bloqueio || validadeInvalida || !justificativaValida) return;
    setOcupado(true);
    setErro("");
    chaveEmissao.current ??= gerarUuid();
    try {
      exibir(await api.emitir(atual, chaveEmissao.current, validade, itensCalculados,
        precisaJustificar ? justificativa : undefined));
    } catch (e) {
      setConfirmando(false);
      setErro(mensagem(e));
      setConflito(e instanceof ErroOrcamento && [400, 403, 409].includes(e.status));
    } finally {
      setOcupado(false);
    }
  }
  async function salvar() {
    if (ocupado || !decimal || !itens.length || total === null || longo || !justificativaValida || produtoIndisponivel) return;
    setOcupado(true);
    setDescarte(null);
    setErro("");
    chave.current ??= gerarUuid();
    try {
      concluir(await api.salvar(
        atual, chave.current, itensCalculados, decimal, texto,
        escolha === null ? null : escolha?.id,
        precisaJustificar ? justificativa : undefined,
      ));
    } catch (e) {
      setErro(mensagem(e));
      setConflito(e instanceof ErroOrcamento && (
        e.status === 409 || (preservando && (e.status === 400 || e.status === 403))
      ));
    } finally {
      setOcupado(false);
    }
  }
  async function revisar() {
    setOcupado(true);
    try {
      const persistidos = new Set(atual?.itens.map((item) => item.produtoId));
      const novos = itens.filter((item) => !persistidos.has(item.produtoId)).map((item) => item.produtoId);
      const [recebida, produtos] = await Promise.all([
        atual?.revisaoAtiva ? api.revisao(atual.id) : atual ? api.consultar(atual.id) : null,
        api.conferirNovos(novos),
      ]);
      if (recebida?.estado === "CANCELADO") {
        setErro("Orçamento cancelado. Volte à lista para consultar o histórico.");
        return;
      }
      if (recebida && "versaoComercial" in recebida) {
        setErro("Esta proposta já foi emitida. Volte à lista e abra o orçamento para consultar o documento.");
        setConflito(false);
        return;
      }
      chaveEmissao.current = null;
      if (recebida && recebida.versao !== atual?.versao) {
        setRevisao(recebida);
        return;
      }
      if (recebida) {
        setAtual(recebida);
        setEscolhas(conservarEscolhasRevisadas(atual?.conferenciaPrecos, recebida.conferenciaPrecos, escolhas));
      }
      const porProduto = new Map(produtos.map((produto) => [produto.produtoId, produto]));
      const linhasSalvas = new Map(recebida?.itens.map((item) => [item.produtoId, item]));
      setNovosIndisponiveis(new Set(novos.filter((id) => !porProduto.has(id))));
      setItens(itens.map((item) => {
        const linhaSalva = linhasSalvas.get(item.produtoId);
        if (linhaSalva) {
          return { ...item, catalogoVigente: linhaSalva.catalogoVigente, saldoLivre: linhaSalva.saldoLivre };
        }
        const produto = porProduto.get(item.produtoId);
        return produto
          ? { ...produto, quantidade: item.quantidade, catalogoVigente: true }
          : { ...item, catalogoVigente: false, saldoLivre: undefined };
      }));
      chave.current = null;
      setConflito(false);
      setErro("Confira os preços atualizados antes de salvar novamente.");
    } catch (e) {
      setErro(mensagem(e));
    } finally {
      setOcupado(false);
    }
  }
  function aplicar(d: Detalhe) {
    setDescarte(null);
    setAtual(d);
    setValidade(d.janelaValidade?.sugerida ?? "");
    setEscolha(undefined);
    setItens(d.itens);
    setEscolhas({});
    setNovosIndisponiveis(new Set());
    setJustificativa("");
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
            {atual?.revisaoAtiva ? "Revisão em elaboração. A emissão anterior permanece válida até vencer ou ser substituída." : "Rascunho sem reserva de estoque ou cobrança."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <fieldset disabled={ocupado || confirmando} className="min-w-0 space-y-5">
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
              aoConsultar={(produtos) => setItens((atuais) => atualizarSaldos(atuais, produtos))}
              adicionar={(p) => {
                const novos = incluir(itens, p, atual?.itens);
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
              {elegiveis.some((p) => !p.preservar) && (
                <Button variant="secondary" onClick={() => {
                  alterar();
                  setEscolhas({ ...escolhas, ...Object.fromEntries(elegiveis.map(({ item }) => [item.produtoId, "ANTERIOR"])) });
                }}>
                  Preservar todos os preços anteriores elegíveis
                </Button>
              )}
              <Itens
                itens={itens}
                linhas={linhas}
                novosIndisponiveis={novosIndisponiveis}
                podeAutorizar={!!atual?.conferenciaPrecos?.podeAutorizarExcecao}
                escolher={(id, valor) => {
                  alterar();
                  setEscolhas({ ...escolhas, [id]: valor });
                }}
                alterar={atualizar}
                remover={removerItem}
              />
              {precisaJustificar && atual?.conferenciaPrecos?.podeAutorizarExcecao && (
                <div className="space-y-2">
                  <Label htmlFor="justificativa-preco">Justificativa da exceção de preço</Label>
                  <Textarea
                    id="justificativa-preco"
                    rows={3}
                    value={justificativa}
                    required
                    aria-invalid={erroJustificativa}
                    aria-describedby={erroJustificativa ? "erro-justificativa-preco ajuda-justificativa-preco" : "ajuda-justificativa-preco"}
                    onChange={(e) => {
                      alterar();
                      setJustificativa(e.target.value);
                    }}
                  />
                  <p id="ajuda-justificativa-preco" className="text-xs text-muted">
                    A justificativa será auditada. Informe o motivo comercial sem dados pessoais.
                  </p>
                  {erroJustificativa && (
                    <p id="erro-justificativa-preco" role="alert" className="text-sm text-danger">
                      Informe uma justificativa de 1 a 500 caracteres.
                    </p>
                  )}
                </div>
              )}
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
            {janela && (
              <div className="space-y-2">
                <Label htmlFor="validade">Validade da proposta (Brasília)</Label>
                <Input id="validade" type="date" min={janela.minima} max={janela.maxima}
                  value={validade} required aria-invalid={validadeInvalida} aria-describedby="orientacao-validade"
                  onChange={(e) => { setValidade(e.target.value); chaveEmissao.current = null; }} />
                <p id="orientacao-validade" className="text-sm text-muted">
                  Escolha de hoje até 90 dias. A validade só será registrada na emissão.
                </p>
                {bloqueio && <p className="text-sm">{bloqueio}</p>}
              </div>
            )}
            {erro && (
              <p role="alert" className="text-sm text-danger">
                {erro}
              </p>
            )}
            {conflito && !revisao && (
              <Button variant="secondary" onClick={revisar}>
                {atual ? "Revisar versão salva" : "Revisar preços do catálogo"}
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
          {confirmando && total !== null ? (
            <div className="space-y-3">
              <p role="alert" className="text-sm">
                Emitir {atual?.numero} por {reais(total)} até {validade.split("-").reverse().join("/")}?
                Os dados e preços ficarão fixos nesta versão. {atual?.revisaoAtiva && "A nova versão substituirá a anterior. "}A emissão não reserva estoque.
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="secondary" disabled={ocupado} onClick={() => setConfirmando(false)}>Voltar</Button>
                <Button ref={confirmar} loading={ocupado} onClick={emitir}>Confirmar emissão</Button>
              </div>
            </div>
          ) : <>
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
            disabled={(!edicaoPendente && !mudou) || !itens.length || total === null || longo || !justificativaValida || produtoIndisponivel}
            onClick={salvar}
          >
            {atual?.revisaoAtiva ? "Salvar revisão" : "Salvar rascunho"}
          </Button>
          {atual?.podeCancelar && !atual.revisaoAtiva && !descarte && (
            <CancelarOrcamento alvo={atual} api={api} bloqueado={ocupado || pendente || conflito} cancelado={cancelado} />
          )}
          {janela && atual && !descarte && subtotal !== null && total !== null && (
            <PreviaOrcamento atual={atual} itens={itensCalculados} subtotal={subtotal} total={total}
              bloqueada={ocupado || !!alterado || conflito} />
          )}
          {janela && !descarte && (
            <Button variant="secondary" disabled={ocupado || !!bloqueio || validadeInvalida || !justificativaValida || conflito || total === null}
              onClick={() => setConfirmando(true)}>{atual?.revisaoAtiva ? "Emitir revisão" : "Emitir orçamento"}</Button>
          )}
          </>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
