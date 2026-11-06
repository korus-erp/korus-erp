import { Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import styles from "./stock-workspace.module.css";

export function StockProduct({ name }: { name: string }) {
  return (
    <span className={styles.product}>
      <span className={styles.productIcon}>
        <Package aria-hidden="true" size={17} />
      </span>
      <span>{name}</span>
    </span>
  );
}

export function StockPagination({
  pagina,
  total,
  disabled,
  onChange,
}: {
  pagina: number;
  total: number;
  disabled: boolean;
  onChange: (page: number) => void;
}) {
  const primeiro = (pagina - 1) * 20 + 1;
  return (
    <div className={styles.pagination}>
      <span>
        {!total
          ? "0 registros"
          : primeiro > total
            ? `0 nesta página · ${total} registros`
            : `${primeiro}–${Math.min(pagina * 20, total)} de ${total} registros`}
      </span>
      <div className={styles.pages}>
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled || pagina <= 1}
          onClick={() => onChange(pagina - 1)}
        >
          Anterior
        </Button>
        <span className={styles.pageNumber} aria-label={`Página ${pagina}`}>
          {pagina}
        </span>
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled || pagina * 20 >= total}
          onClick={() => onChange(pagina + 1)}
        >
          Próxima
        </Button>
      </div>
    </div>
  );
}
