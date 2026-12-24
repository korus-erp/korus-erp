import { Component } from "react";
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
import { identificacao, reais, type Documento } from "../model/orcamento";

const data = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

type Props = { documento: Documento; fechar: () => void };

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

function DetalheEmitido({ documento: d, fechar }: Props) {
  return (
    <Dialog
      open
      onOpenChange={(aberto) => {
        if (!aberto) fechar();
      }}
    >
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Orçamento — documento não fiscal</DialogTitle>
          <DialogDescription>
            {d.numero} · Versão {d.versaoComercial} ·{" "}
            {d.estado === "EXPIRADO" ? "ORÇAMENTO EXPIRADO" : "Emitido"}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="space-y-4 text-sm [overflow-wrap:anywhere]">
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
          <Button onClick={fechar}>Voltar à lista</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
