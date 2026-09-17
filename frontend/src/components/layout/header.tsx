import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icons";

export function Header({ onOpenMenu }: { onOpenMenu: () => void }) {
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-line bg-surface/95 px-4 backdrop-blur sm:px-6 lg:px-8">
      <div className="flex items-center gap-3">
        <button
          aria-label="Abrir menu principal"
          className="icon-button lg:hidden"
          onClick={onOpenMenu}
          type="button"
        >
          <Icon name="menu" />
        </button>
        <div className="hidden items-center gap-2 text-sm text-muted sm:flex">
          <span className="h-2 w-2 rounded-full bg-success" />
          Ambiente de demonstração
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Badge tone="info">Dados fictícios</Badge>
        <span className="hidden h-8 w-px bg-line sm:block" />
        <div className="hidden text-right sm:block">
          <p className="text-sm font-semibold text-ink">Super Admin</p>
          <p className="text-xs text-muted">Acesso interno</p>
        </div>
        <span className="grid h-9 w-9 place-items-center rounded-full bg-secondary text-xs font-bold text-white">
          SA
        </span>
      </div>
    </header>
  );
}
