import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";

export function Header({ onOpenMenu }: { onOpenMenu: () => void }) {
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-surface/95 px-4 backdrop-blur sm:px-6 lg:px-8">
      <div className="flex items-center gap-3">
        <Button
          aria-label="Abrir menu principal"
          className="lg:hidden"
          onClick={onOpenMenu}
          size="icon"
          variant="secondary"
        >
          <Icon name="menu" />
        </Button>
        <div className="hidden sm:block">
          <p className="text-sm font-medium text-ink">Administração</p>
          <p className="text-[11px] text-muted">Plataforma Korus</p>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <div className="hidden text-right sm:block">
          <p className="text-sm font-semibold text-ink">Super Admin</p>
          <p className="text-xs text-muted">Acesso interno</p>
        </div>
        <span className="grid h-8 w-8 place-items-center rounded-full border border-line bg-subtle text-[11px] font-bold text-ink">
          SA
        </span>
      </div>
    </header>
  );
}
