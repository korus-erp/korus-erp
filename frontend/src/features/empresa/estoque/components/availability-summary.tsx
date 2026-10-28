import { ArrowRight, Package } from "lucide-react";
import { LoadingState } from "@/components/ui/states";
import { Card } from "@/components/ui/card";
import styles from "./stock-workspace.module.css";

export function AvailabilitySummary({
  loading,
  error,
  before,
  after,
  destination,
  total,
  productName,
  location,
  control,
  classification,
  onRetry,
}: {
  loading: boolean;
  error: string;
  before: number | null;
  after: number | null;
  destination?: { before: number; after: number } | null;
  total?: number;
  productName?: string;
  location?: string;
  control?: string;
  classification?: string;
  onRetry: () => void;
}) {
  return (
    <Card className={styles.summary} aria-label="Disponibilidade">
      <h3>
        <Package size={19} aria-hidden="true" />
        {total === undefined ? "Saldo do produto" : "Disponibilidade"}
      </h3>
      {productName && <p className="text-xs text-muted">{productName}</p>}
      {loading ? (
        <LoadingState spinnerOnly message="Consultando disponibilidade…" />
      ) : error ? (
        <>
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-3 cursor-pointer text-sm underline"
          >
            Consultar novamente
          </button>
        </>
      ) : before === null ? (
        <p className="mt-3 text-sm leading-6 text-muted">
          Selecione um produto e um local para consultar a disponibilidade.
        </p>
      ) : (
        <>
          <p className={styles.summaryBalance}>
            {before.toLocaleString("pt-BR")}
          </p>
          <p className="text-xs text-muted">
            {location
              ? `disponíveis em ${location}`
              : "disponíveis na classificação selecionada"}
          </p>
          {destination ? (
            <div className={styles.flow}>
              <div>
                <span className={styles.subtext}>Origem após</span>
                <strong>{after?.toLocaleString("pt-BR") ?? "—"}</strong>
              </div>
              <ArrowRight size={18} aria-hidden="true" />
              <div>
                <span className={styles.subtext}>Destino após</span>
                <strong>{destination.after.toLocaleString("pt-BR")}</strong>
              </div>
            </div>
          ) : (
            <div className="mt-4 flex justify-between gap-3 border-b border-line py-3 text-sm">
              <span className="text-muted">Após a operação</span>
              <strong className="font-semibold">
                {after?.toLocaleString("pt-BR") ?? "—"}
              </strong>
            </div>
          )}
          <dl className="divide-y divide-line text-xs">
            {[
              ["Controle", control],
              ["Classificação", classification],
              ["Total na filial", total?.toLocaleString("pt-BR")],
              ["Após movimentar", total?.toLocaleString("pt-BR")],
            ]
              .filter(([, value]) => value !== undefined)
              .map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3 py-3">
                  <dt className="text-muted">{label}</dt>
                  <dd className="text-right font-medium">{value}</dd>
                </div>
              ))}
          </dl>
          <p className="mt-4 text-xs leading-5 text-muted">
            A disponibilidade será revalidada ao confirmar.
          </p>
        </>
      )}
    </Card>
  );
}
