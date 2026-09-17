import type {
  AdministrativePending,
  DashboardAuditAction,
  InvitationSummary,
  RegistrationSummary,
} from "../model/dashboard.types";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/states";
import { Icon, type IconName } from "@/components/ui/icons";

export function SectionHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <div>
        <h2 className="font-bold text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
      </div>
      {children}
    </div>
  );
}

function SummaryItem({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: number;
  icon: IconName;
  tone: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-control bg-subtle p-3">
      <span className={`grid h-9 w-9 place-items-center rounded-lg ${tone}`}>
        <Icon name={icon} className="h-4 w-4" />
      </span>
      <div className="min-w-0">
        <p className="text-xl font-bold text-ink">{value}</p>
        <p className="truncate text-xs text-muted">{label}</p>
      </div>
    </div>
  );
}

export function CompanyRegistrationSummary({
  summary,
}: {
  summary: RegistrationSummary;
}) {
  return (
    <div className="grid gap-3 p-5 sm:grid-cols-3 sm:p-6">
      <SummaryItem label="Empresas principais" value={summary.principal} icon="building" tone="bg-primary-soft text-primary-strong" />
      <SummaryItem label="Franquias" value={summary.franchise} icon="building" tone="bg-success-soft text-success" />
      <SummaryItem label="Independentes" value={summary.independent} icon="building" tone="bg-warning-soft text-warning" />
    </div>
  );
}

export function InvitationSummaryCard({ summary }: { summary: InvitationSummary }) {
  return (
    <div className="grid gap-3 p-5 sm:grid-cols-2 sm:p-6">
      <SummaryItem label="Pendentes" value={summary.pending} icon="clock" tone="bg-warning-soft text-warning" />
      <SummaryItem label="Expirados" value={summary.expired} icon="alert" tone="bg-danger-soft text-danger" />
    </div>
  );
}

const pendingTone = {
  financial: { badge: "warning" as const, label: "Financeiro", icon: "wallet" as const },
  "invitation-pending": { badge: "info" as const, label: "Convite pendente", icon: "mail" as const },
  "invitation-expired": { badge: "danger" as const, label: "Convite expirado", icon: "alert" as const },
};

export function AdministrativePendingList({ items }: { items: AdministrativePending[] }) {
  return (
    <Card>
      <SectionHeader title="Pendências administrativas" description="Empresas que exigem atenção" />
      <div className="divide-y divide-line px-5 sm:px-6">
        {items.length === 0 ? (
          <div className="py-5">
            <EmptyState title="Nenhuma pendência" description="Não há itens administrativos para revisar." />
          </div>
        ) : (
          items.map((item) => {
            const tone = pendingTone[item.kind];
            return (
              <div className="flex items-start gap-3 py-4" key={item.id}>
                <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-subtle text-muted">
                  <Icon name={tone.icon} className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-ink">{item.company}</p>
                    <Badge tone={tone.badge}>{tone.label}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted">{item.description}</p>
                </div>
              </div>
            );
          })
        )}
      </div>
    </Card>
  );
}

const dateFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

export function RecentAuditList({ actions }: { actions: DashboardAuditAction[] }) {
  return (
    <div className="divide-y divide-line px-5 sm:px-6">
      {actions.length === 0 ? (
        <div className="py-5">
          <EmptyState title="Nenhuma ação no período" description="Ajuste o período para consultar outros registros." />
        </div>
      ) : (
        actions.map((action) => (
          <div className="grid gap-2 py-4 sm:grid-cols-[9rem_1fr] sm:gap-4" key={action.id}>
            <div className="flex items-center gap-2 text-xs font-medium text-muted">
              <Icon name="clock" className="h-4 w-4" />
              <time dateTime={action.occurredAt}>
                {dateFormatter.format(new Date(action.occurredAt)).replace(",", " às")}
              </time>
            </div>
            <div>
              <p className="text-sm text-ink">
                <span className="font-semibold">{action.actor}</span> {action.action.toLowerCase()}
              </p>
              <p className="mt-1 text-xs text-muted">Afetado: {action.target}</p>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export function QuickActions() {
  return (
    <Card>
      <SectionHeader title="Ações rápidas" description="Disponíveis após a integração com o backend" />
      <div className="grid gap-3 p-5 sm:grid-cols-2 sm:p-6">
        <button className="button-secondary justify-start" disabled type="button">
          <Icon name="plus" className="h-4 w-4" />
          Cadastrar empresa
        </button>
        <button className="button-secondary justify-start" disabled type="button">
          <Icon name="users" className="h-4 w-4" />
          Cadastrar usuário
        </button>
      </div>
    </Card>
  );
}
