import Link from "next/link";
import { Icon, type IconName } from "@/components/ui/icons";

const navigation: Array<{
  label: string;
  icon: IconName;
  href?: string;
  active?: boolean;
}> = [
  { label: "Dashboard", icon: "dashboard", href: "/", active: true },
  { label: "Empresas", icon: "building" },
  { label: "Usuários", icon: "users" },
  { label: "Logs de auditoria", icon: "audit" },
];

function SidebarItem({
  label,
  icon,
  href,
  active,
  onNavigate,
}: (typeof navigation)[number] & { onNavigate?: () => void }) {
  const content = (
    <>
      <Icon name={icon} className="h-5 w-5 shrink-0" />
      <span className="flex-1">{label}</span>
      {!href && (
        <span className="rounded-full bg-sidebar-hover px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sidebar-muted">
          Em breve
        </span>
      )}
    </>
  );

  if (href) {
    return (
      <Link
        aria-current={active ? "page" : undefined}
        className="sidebar-item sidebar-item-active"
        href={href}
        onClick={onNavigate}
      >
        {content}
      </Link>
    );
  }

  return (
    <button
      aria-disabled="true"
      className="sidebar-item cursor-not-allowed opacity-70"
      disabled
      type="button"
    >
      {content}
    </button>
  );
}

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <aside className="flex h-full w-[17rem] flex-col bg-sidebar text-sidebar-ink">
      <div className="flex h-20 items-center gap-3 border-b border-sidebar-line px-6">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary text-lg font-black text-white shadow-logo">
          K
        </span>
        <div>
          <p className="text-xl font-extrabold tracking-tight">Korus</p>
          <p className="text-xs text-sidebar-muted">Super Admin</p>
        </div>
      </div>

      <nav aria-label="Navegação principal" className="flex-1 space-y-1 px-3 py-6">
        <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-sidebar-muted">
          Administração
        </p>
        {navigation.map((item) => (
          <SidebarItem key={item.label} {...item} onNavigate={onNavigate} />
        ))}
      </nav>

      <div className="border-t border-sidebar-line p-4">
        <div className="rounded-xl bg-sidebar-hover p-3">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-primary-soft text-xs font-bold text-primary-strong">
              SA
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">Super Admin</p>
              <p className="truncate text-xs text-sidebar-muted">Ambiente interno Korus</p>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
