import { Card } from "@/components/ui/card";
import { Icon, type IconName } from "@/components/ui/icons";
import type {
  DashboardMetric,
  DashboardMetricTone,
} from "../model/dashboard-data";

const metricIcon: Record<DashboardMetric["id"], IconName> = {
  "registered-companies": "building",
  "active-companies": "building",
  "blocked-companies": "lock",
  "enabled-users": "users",
  "active-branches": "building",
  "period-registrations": "calendar",
  "pending-invitations": "mail",
  "expired-invitations": "alert",
};

const toneClasses: Record<DashboardMetricTone, string> = {
  primary: "bg-primary-soft text-primary-strong",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
};

export function DashboardMetricCard({ metric }: { metric: DashboardMetric }) {
  return (
    <Card
      aria-label={`${metric.label}: ${metric.value ?? "Indisponível"}. ${metric.description}`}
      className="p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold leading-5 text-muted">
            {metric.label}
          </p>
          <p className="mt-1 text-2xl font-bold tracking-tight text-ink">
            {metric.value ?? "Indisponível"}
          </p>
        </div>
        <span
          aria-hidden="true"
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-control ${toneClasses[metric.tone]}`}
        >
          <Icon name={metricIcon[metric.id]} className="h-4 w-4" />
        </span>
      </div>
    </Card>
  );
}
