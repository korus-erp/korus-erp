import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";

export function Header({ onOpenMenu }: { onOpenMenu: () => void }) {
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-line bg-surface px-4 sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <Button
          aria-label="Abrir menu principal"
          className="lg:hidden"
          onClick={onOpenMenu}
          size="icon"
          variant="secondary"
        >
          <Icon name="menu" />
        </Button>
        <p className="truncate text-sm font-semibold text-ink sm:text-base">
          Administração da plataforma
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        <div className="hidden text-right sm:block">
          <p className="text-xs text-muted">Perfil</p>
          <p className="text-sm font-semibold text-ink">Super Admin</p>
        </div>
        <span
          aria-hidden="true"
          className="grid h-9 w-9 place-items-center rounded-full border border-line bg-subtle text-[11px] font-bold text-ink"
        >
          SA
        </span>
        <Button
          className="disabled:hover:bg-transparent"
          disabled
          size="sm"
          title="Saída indisponível nesta etapa"
          variant="ghost"
        >
          Sair
        </Button>
      </div>
    </header>
  );
}
