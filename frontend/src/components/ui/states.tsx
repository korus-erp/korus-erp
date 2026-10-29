import { Button } from "./button";
import { Icon } from "./icons";

export function LoadingState({
  message = "Carregando…",
  spinnerOnly = false,
}: {
  message?: string;
  spinnerOnly?: boolean;
}) {
  return (
    <div
      className={
        spinnerOnly
          ? "grid place-items-center py-8"
          : "grid min-h-[28rem] place-items-center"
      }
      role="status"
      aria-label={message}
    >
      <div className="text-center">
        <span className="mx-auto block h-9 w-9 animate-spin rounded-full border-4 border-primary-soft border-t-primary" />
        <p
          className={
            spinnerOnly ? "sr-only" : "mt-4 text-sm font-medium text-muted"
          }
        >
          {message}
        </p>
      </div>
    </div>
  );
}

export function ErrorState({
  onRetry,
  title = "Não foi possível carregar os dados",
  description = "Os dados estão não disponíveis. Tente carregar novamente.",
}: {
  onRetry: () => void;
  title?: string;
  description?: string;
}) {
  return (
    <div className="grid min-h-[28rem] place-items-center" role="alert">
      <div className="max-w-md text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-danger-soft text-danger">
          <Icon name="alert" />
        </span>
        <h2 className="mt-4 text-lg font-bold text-ink">{title}</h2>
        <p className="mt-2 text-sm text-muted">{description}</p>
        <Button className="mt-5" onClick={onRetry}>
          <Icon name="refresh" className="h-4 w-4" />
          Tentar novamente
        </Button>
      </div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-control border border-dashed border-line px-5 py-8 text-center">
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="mt-1 text-sm text-muted">{description}</p>
    </div>
  );
}
