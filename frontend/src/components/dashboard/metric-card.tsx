import { Card } from "@/components/ui/card";
import { Icon, type IconName } from "@/components/ui/icons";

type MetricCardProps = {
  label: string;
  value: number | null;
  description: string;
  icon: IconName;
  tone: "primary" | "success" | "warning" | "danger";
};

const iconTone = {
  primary: "bg-primary-soft text-primary-strong",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
};

export function MetricCard({
  label,
  value,
  description,
  icon,
  tone,
}: MetricCardProps) {
  return (
    <Card className="relative overflow-hidden p-5 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-muted">{label}</p>
          <p className="mt-3 text-3xl font-extrabold tracking-tight text-ink">
            {value ?? "Não disponível"}
          </p>
        </div>
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${iconTone[tone]}`}>
          <Icon name={icon} />
        </span>
      </div>
      <p className="mt-4 border-t border-line pt-4 text-xs leading-5 text-muted">
        {description}
      </p>
    </Card>
  );
}
