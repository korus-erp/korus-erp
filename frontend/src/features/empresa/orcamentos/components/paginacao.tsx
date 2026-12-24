import {
  Pagination,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import type { Pagina } from "../model/orcamento";

export function Paginacao({
  resultado: { pagina, limite, total },
  carregar,
  bloqueada = false,
}: {
  resultado: Pagina<unknown>;
  carregar: (pagina: number) => void;
  bloqueada?: boolean;
}) {
  const paginas = Math.ceil(total / limite);
  if (paginas <= 1) return null;
  return (
    <Pagination className="flex-wrap items-center justify-end gap-3 border-t border-line p-4 text-sm">
      <PaginationPrevious
        disabled={bloqueada || pagina === 1}
        onClick={() => carregar(pagina - 1)}
      />
      Página {pagina} de {paginas}
      <PaginationNext
        disabled={bloqueada || pagina >= paginas}
        onClick={() => carregar(pagina + 1)}
      />
    </Pagination>
  );
}
