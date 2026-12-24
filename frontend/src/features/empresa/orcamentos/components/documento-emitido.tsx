import { ConferenciaConversao } from "./conferencia-conversao";
import { ResponsiveRecordContent } from "@/components/ui/record-card";
import { CancelarOrcamento } from "./cancelar-orcamento";
import { gerarUuid } from "@/lib/uuid";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { ErroOrcamento, mensagem, type Api } from "../services/orcamentos-http";
import { Component, useEffect, useState, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogBody,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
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
import {
  estadosOrcamento,
  situacoesVenda,
  identificacao,
  reais,
  type Documento,
  type Detalhe,
} from "../model/orcamento";

const data = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

type Props = {
  documento: Documento;
  voltarDaConversao: () => void;
  fechar: () => void;
  api: Api;
  abrir: (d: Detalhe) => void;
  descartada: () => void;
  cancelado: () => void;
};

export class DocumentoEmitido extends Component<Props, { falha: boolean }> {
  state = { falha: false };

  static getDerivedStateFromError() {
    return { falha: true };
  }

  render() {
    if (!this.state.falha) return <DetalheEmitido {...this.props} />;
    const { fechar, documento } = this.props;
    return (
      <Dialog
        open
        onOpenChange={(aberto) => {
          if (!aberto) fechar();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Emissão confirmada · {documento.numero}</DialogTitle>
            <DialogDescription>
              Não foi possível exibir a versão emitida. Volte à lista e abra o
              orçamento novamente.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={fechar}>Voltar à lista</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
}

function DetalheEmitido({ voltarDaConversao, documento, fechar, api, abrir, descartada, cancelado }: Props) {
  const [conferindo, conferir] = useState(false);
  const [d, setDocumento] = useState(documento);
  const [pdf, setPdf] = useState<string>();
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf); }, [pdf]);
  const [motivo, setMotivo] = useState<string>();
  const [conflito, setConflito] = useState(false);
  const [revisao, setRevisao] = useState<Detalhe>();
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const chave = useRef<string | null>(null);
  const substituida = d.estado === "SUBSTITUIDA" || d.substituida;
  async function executar(
    acao:
      "baixar" | "visualizar" | "conferir" | "anterior" | "atual" | "editar" | "descartar" | "proxima",
  ) {
    if (ocupado) return;
    setErro("");
    setOcupado(true);
    try {
      if (acao === "baixar" || acao === "visualizar") {
        const url = URL.createObjectURL(await api.pdf(d));
        if (acao === "visualizar") {
          setPdf(url);
        } else {
          const link = document.createElement("a");
          link.href = url;
          link.download = d.numero + "-v" + d.versaoComercial + ".pdf";
          try {
            link.click();
          } finally {
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }
        }
      } else if (acao === "conferir") {
        const atual = await api.revisao(d.id);
        setRevisao(atual);
        setDocumento({ ...d, versaoAtual: atual.versao });
        chave.current = null;
        setConflito(false);
      } else if (acao === "atual") {
        const atual = await api.consultar(d.id);
        if ("versaoComercial" in atual) setDocumento(atual);
      } else if (acao === "anterior" || acao === "proxima") {
        setDocumento(
          await api.versao(
            d.id,
            d.versaoComercial + (acao === "anterior" ? -1 : 1),
          ),
        );
      } else if (acao === "descartar") {
        chave.current ??= gerarUuid();
        await api.revisar(d, chave.current, motivo!.trim());
        descartada();
      } else {
        if (!d.revisaoAtiva) {
          chave.current ??= gerarUuid();
          await api.revisar(d, chave.current);
        }
        abrir(await api.revisao(d.id));
      }
    } catch (e) {
      if (
        acao === "descartar" &&
        e instanceof ErroOrcamento &&
        e.status === 409
      )
        setConflito(true);
      setErro(acao === "baixar" || acao === "visualizar"
        ? "Versão " + d.versaoComercial + " emitida. Falha ao obter o PDF. Tente novamente sem emitir outra versão."
        : mensagem(e));
    } finally {
      setOcupado(false);
    }
  }
  const elegivel = api.pdv && !substituida && !d.revisaoAtiva && d.estado === "EMITIDO";
  if (conferindo && api.pdv && elegivel) return (
    <Dialog open onOpenChange={aberto => { if (!aberto) voltarDaConversao(); }}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Conferir conversão</DialogTitle>
          <DialogDescription>Selecione o caixa, os locais e as unidades da proposta.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <ConferenciaConversao {...api.pdv} id={d.id} versaoAtual={d.versaoAtual} versaoComercial={d.versaoComercial} />
        </DialogBody>
        <DialogFooter><Button variant="ghost" onClick={voltarDaConversao}>Voltar à lista</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
  return (
    <Dialog
      open
      onOpenChange={(aberto) => {
        if (!aberto && !ocupado) fechar();
      }}
    >
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Orçamento — documento não fiscal</DialogTitle>
          <DialogDescription>
            {d.numero} · Versão {d.versaoComercial} ·{" "}
            {d.estado === "CANCELADO"
              ? substituida ? "ORÇAMENTO CANCELADO · VERSÃO SUBSTITUÍDA" : "ORÇAMENTO CANCELADO"
              : substituida
              ? "VERSÃO SUBSTITUÍDA"
              : d.estado === "EXPIRADO"
                ? "ORÇAMENTO EXPIRADO"
                : estadosOrcamento[d.estado]}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="space-y-4 text-sm [overflow-wrap:anywhere]">
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={ocupado} onClick={() => executar("visualizar")}>
                Visualizar e imprimir PDF
              </Button>
              <Button disabled={ocupado} onClick={() => executar("baixar")}>Baixar PDF</Button>
            </div>
            {api.pdv && !substituida && d.revisaoAtiva && (
              <p>Emita ou descarte a revisão antes de converter a proposta em venda.</p>
            )}
            {elegivel && (d.frete === "0.00" ?
              <Button disabled={ocupado} onClick={() => conferir(true)}>Converter em venda</Button> :
              <p>Para converter em venda, revise a proposta e emita uma versão sem frete para retirada.</p>
            )}
            {!!d.tentativas?.length && (
              <section aria-label="Tentativas de conversão" className="space-y-2">
                <h3 className="font-semibold">Tentativas de conversão</h3>
                <ol className="divide-y divide-line rounded-card border border-line bg-surface">
                  {d.tentativas.map((t, i) => {
                    const titulo = "Tentativa " + (i + 1);
                    const situacao = t.estado === "ATIVA" ? "Em conversão" :
                      t.estado === "CONCLUIDA" ? "Convertido" : "Encerrada sem conversão";
                    const campos = [
                      { label: "Data", value: data(t.criadaEm) },
                      { label: "Situação", value: situacao },
                      ...(t.situacaoVenda ? [{ label: "Venda", value: situacoesVenda[t.situacaoVenda] }] : []),
                    ];
                    return (
                      <li key={t.vendaId ?? i} className="px-4">
                        <ResponsiveRecordContent title={titulo} titleLabel="Tentativa" fields={campos}
                          desktop={<div className="flex flex-wrap gap-4 py-4">
                            <strong>{titulo}</strong>
                            {campos.map(({ label, value }) => <span key={label}>{label} · {value}</span>)}
                          </div>} />
                        {api.pdv && t.vendaId && (
                          <div className="flex flex-wrap gap-4 text-interactive underline">
                            <a className="inline-flex min-h-11 items-center" href={`/app/vendas/${t.vendaId}?filialId=${api.pdv.filialId}`}>Ver venda</a>
                            {t.podeRetomar && <a className="inline-flex min-h-11 items-center" href={`/app/vendas/nova?filialId=${api.pdv.filialId}&carrinho=${t.vendaId}`}>Retomar carrinho</a>}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}
            {pdf && (
              <Dialog open onOpenChange={(aberto) => { if (!aberto) setPdf(undefined); }}>
                <DialogContent className="max-w-5xl">
                  <DialogHeader>
                    <DialogTitle>{d.numero} · Versão {d.versaoComercial}</DialogTitle>
                    <DialogDescription>
                      Use a opção de impressão do leitor de PDF. Se o navegador não exibir o arquivo, volte e escolha Baixar PDF.
                    </DialogDescription>
                  </DialogHeader>
                  <DialogBody>
                    <iframe title="Orçamento em PDF" src={pdf} className="h-[60dvh] w-full" />
                  </DialogBody>
                  <DialogFooter>
                    <Button onClick={() => setPdf(undefined)}>Voltar ao documento</Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            )}
            {revisao && motivo !== undefined && (
              <section className="rounded-card bg-subtle p-3">
                <h3 className="font-semibold">
                  Revisão atualizada · {reais(revisao.total)}
                </h3>
                <p>
                  {identificacao(revisao.cliente, revisao.clienteVinculado)}
                </p>
                <ul>
                  {revisao.itens.map((item) => (
                    <li key={item.produtoId}>
                      {item.quantidade} × {item.nome} ·{" "}
                      {reais(item.precoUnitario)} por unidade
                    </li>
                  ))}
                </ul>
                <p>Frete estimado · {reais(revisao.frete)}</p>
                <p>{revisao.observacoes}</p>
              </section>
            )}
            <section>
              <h3 className="font-semibold">
                {d.empresa} · {d.filial}
              </h3>
              <p>
                CNPJ {d.cnpj} · {d.endereco} · {d.contato}
              </p>
              <p>
                Emissão em {data(d.emitidoEm)} · Validade até{" "}
                {data(d.validadeAte)} (Brasília)
              </p>
              <p>Vendedor original · {d.vendedor}</p>
              <p>Responsável pela emissão · {d.responsavel}</p>
              <p>{identificacao(d.cliente, d.clienteVinculado)}</p>
            </section>
            <Table>
              <TableCaption className="sr-only">
                Produtos da versão emitida
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Produto</TableHead>
                  <TableHead>Quantidade</TableHead>
                  <TableHead>Unitário</TableHead>
                  <TableHead>Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.itens.map((i, posicao) => (
                  <TableRow key={posicao}>
                    <TableCell>
                      {i.nome}
                      <p className="text-muted">{i.atributos.join(" · ")}</p>
                    </TableCell>
                    <TableCell>{i.quantidade}</TableCell>
                    <TableCell>{reais(i.precoUnitario)}</TableCell>
                    <TableCell>{reais(i.total)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="rounded-card bg-subtle p-4 text-right tabular-nums">
              <p>Subtotal · {reais(d.subtotal)}</p>
              <p>Frete estimado · {reais(d.frete)}</p>
              <p className="font-semibold">Total · {reais(d.total)}</p>
            </div>
            {d.observacoes && (
              <p className="whitespace-pre-wrap">{d.observacoes}</p>
            )}
            <p className="text-muted">{d.condicoes}</p>
          </div>
        </DialogBody>
        <DialogFooter>
          <div
            aria-busy={ocupado}
            className="flex w-full flex-wrap items-center justify-end gap-2"
          >
            {erro && (
              <p role="alert" className="w-full text-sm text-danger">
                {erro}
              </p>
            )}
            {motivo !== undefined ? (
              <>
                <p className="w-full text-sm">
                  Descartar a revisão de {d.numero}? A versão{" "}
                  {d.versaoComercial} e sua validade serão mantidas. Evite dados
                  pessoais.
                </p>
                {conflito && (
                  <Button
                    variant="secondary"
                    disabled={ocupado}
                    onClick={() => executar("conferir")}
                  >
                    Conferir revisão atualizada
                  </Button>
                )}
                {revisao && (
                  <p role="status">
                    Confira a revisão atualizada de {reais(revisao.total)} no
                    início do documento antes de confirmar.
                  </p>
                )}
                <Label htmlFor="motivo-descarte">
                  Justificativa do descarte
                </Label>
                <Textarea
                  id="motivo-descarte"
                  autoFocus
                  value={motivo}
                  disabled={ocupado}
                  maxLength={500}
                  onChange={(e) => {
                    chave.current = null;
                    setMotivo(e.target.value);
                  }}
                />
                <Button
                  variant="secondary"
                  disabled={ocupado}
                  onClick={() => setMotivo(undefined)}
                >
                  Voltar
                </Button>
                <Button
                  variant="destructive"
                  disabled={conflito || !motivo.trim()}
                  loading={ocupado}
                  onClick={() => executar("descartar")}
                >
                  Confirmar descarte
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" disabled={ocupado} onClick={fechar}>
                  Voltar à lista
                </Button>
                {d.versaoComercial > 1 && (
                  <Button
                    variant="secondary"
                    disabled={ocupado}
                    onClick={() => executar("anterior")}
                  >
                    Versão anterior
                  </Button>
                )}
                {substituida ? (
                  <>
                    <Button
                      variant="secondary"
                      disabled={ocupado}
                      onClick={() => executar("proxima")}
                    >
                      Próxima versão
                    </Button>
                    <Button
                      disabled={ocupado}
                      onClick={() => executar("atual")}
                    >
                      Versão atual
                    </Button>
                  </>
                ) : !api.somenteLeitura && (d.estado === "EMITIDO" || d.estado === "EXPIRADO") && (
                  <>
                    {d.podeCancelar && <CancelarOrcamento api={api} alvo={d} bloqueado={ocupado} cancelado={cancelado} />}
                    {d.revisaoAtiva && (
                      <Button
                        variant="destructive"
                        disabled={ocupado}
                        onClick={() => setMotivo("")}
                      >
                        Descartar revisão
                      </Button>
                    )}
                    <Button
                      disabled={ocupado}
                      onClick={() => executar("editar")}
                    >
                      {d.revisaoAtiva ? "Retomar revisão" : "Iniciar revisão"}
                    </Button>
                  </>
                )}
              </>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
