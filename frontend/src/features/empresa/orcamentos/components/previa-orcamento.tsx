import { korusBrand } from "@/config/brand";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useMarcaDocumento } from "@/features/empresa/white-label/hooks/use-marca-documento";
import {
  identificacao,
  linha,
  reais,
  type Detalhe,
  type Item,
} from "../model/orcamento";

function Cabecalho() {
  const { marca, onLogoFailure, onLogoReady } = useMarcaDocumento(true);
  return (
    <div
      className="flex items-center gap-4 border-b-4 p-3 font-semibold"
      style={{
        background: marca.colors.header,
        color: marca.colors.headerForeground,
        borderColor: marca.colors.primary,
      }}
    >
      {marca.logoWideUrl && (
        <Image
          unoptimized
          src={marca.logoWideUrl}
          width={96}
          height={36}
          alt=""
          onError={onLogoFailure}
          onLoad={onLogoReady}
          className="h-10 w-24 bg-white object-contain p-1"
        />
      )}
      {marca !== korusBrand && marca.name}
    </div>
  );
}

export function PreviaOrcamento({
  atual,
  itens,
  total,
  subtotal,
  bloqueada,
}: {
  atual: Detalhe;
  itens: Item[];
  total: bigint;
  subtotal: bigint;
  bloqueada: boolean;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary" disabled={bloqueada}>
          Visualizar prévia
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>RASCUNHO · {atual.numero}</DialogTitle>
          <DialogDescription>
            Prévia da proposta com os preços selecionados. A emissão ainda não
            foi confirmada.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="space-y-4 text-sm [overflow-wrap:anywhere]">
            <Cabecalho />
            <p className="text-lg font-semibold">
              Orçamento — documento não fiscal
            </p>
            <div>
              <p>Vendedor original · {atual.vendedor}</p>
              <p>
                Cliente · {identificacao(atual.cliente, atual.clienteVinculado)}
              </p>
            </div>
            <ul className="divide-y divide-line border-y border-line">
              {itens.map((item) => (
                <li
                  key={item.produtoId}
                  className="flex flex-wrap justify-between gap-2 py-3"
                >
                  <div>
                    <h3 className="font-semibold">{item.nome}</h3>
                    <p className="text-muted">
                      {item.quantidade} × {reais(item.precoUnitario)}
                    </p>
                  </div>
                  <p>{reais(linha(item)!)}</p>
                </li>
              ))}
            </ul>
            <div className="rounded-card bg-subtle p-4 text-right tabular-nums">
              <p>Subtotal · {reais(subtotal)}</p>
              <p>Frete estimado · {reais(atual.frete)}</p>
              <p className="font-semibold">Total · {reais(total)}</p>
            </div>
            {atual.observacoes && (
              <p className="whitespace-pre-wrap">{atual.observacoes}</p>
            )}
          </div>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Voltar à edição</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
