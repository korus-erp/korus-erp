import { StockProduct } from "@/features/empresa/estoque/components/stock-ui";
import { RecordActions } from "@/components/ui/record-actions";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { SaldoLocal } from "../model/local";

export function DistributionTable({
  items,
  onMove,
  canMove,
  moveHref,
}: {
  items: SaldoLocal[];
  onMove?: (saldo: SaldoLocal) => void;
  canMove?: (saldo: SaldoLocal) => boolean;
  moveHref?: (saldo: SaldoLocal) => string;
}) {
  return (
    <Table>
      <TableCaption className="sr-only">Saldos por local</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Produto</TableHead>
          <TableHead>Local</TableHead>
          <TableHead className="text-right">Quantidade física</TableHead>
          <TableHead className="text-right">Reservado</TableHead>
          <TableHead className="text-right">Disponível</TableHead>
          {(onMove || moveHref) && (
            <TableHead className="text-right" mobileRole="actions">Ações</TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => (
          <TableRow key={`${item.produtoId}-${item.localId}`}>
            <TableCell className="font-medium">
              <StockProduct name={item.produto} />
            </TableCell>
            <TableCell>{item.local}</TableCell>
            <TableCell className="text-right tabular-nums">
              {item.quantidade.toLocaleString("pt-BR")}
            </TableCell>
            <TableCell className="text-right tabular-nums">{item.reservado?.toLocaleString("pt-BR") ?? "—"}</TableCell>
            <TableCell className="text-right tabular-nums">{item.disponivel?.toLocaleString("pt-BR") ?? "—"}</TableCell>
            {(onMove || moveHref) && (
              <TableCell className="text-right">
                <RecordActions record={`${item.produto} em ${item.local}`} actions={[
                  moveHref && item.disponivel > 0 && canMove?.(item)
                    ? { label: "Movimentar", href: moveHref(item) }
                    : { label: "Movimentar", disabled: !(item.disponivel > 0) || !canMove?.(item), onAction: () => onMove?.(item) },
                ]} />
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
