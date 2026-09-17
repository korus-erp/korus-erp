import { Icon } from "./icons";

export function LoadingState() {
  return (
    <div className="grid min-h-[28rem] place-items-center" role="status">
      <div className="text-center">
        <span className="mx-auto block h-9 w-9 animate-spin rounded-full border-4 border-primary-soft border-t-primary" />
        <p className="mt-4 text-sm font-medium text-muted">Carregando o dashboard…</p>
      </div>
    </div>
  );
}

export function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="grid min-h-[28rem] place-items-center" role="alert">
      <div className="max-w-md text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-danger-soft text-danger">
          <Icon name="alert" />
        </span>
        <h2 className="mt-4 text-lg font-bold text-ink">Não foi possível carregar os dados</h2>
        <p className="mt-2 text-sm text-muted">
          Os indicadores estão não disponíveis. Tente carregar novamente.
        </p>
        <button className="button-primary mt-5" onClick={onRetry} type="button">
          <Icon name="refresh" className="h-4 w-4" />
          Tentar novamente
        </button>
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
