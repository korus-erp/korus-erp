import { Card } from "@/components/ui/card";
import { Icon, type IconName } from "@/components/ui/icons";
import {
  formatDateTimePtBr,
  type AdministrativeAction,
  type AdministrativeActionKind,
} from "../model/dashboard-data";

const actionPresentation: Record<
  AdministrativeActionKind,
  { icon: IconName; className: string }
> = {
  "company-created": {
    icon: "building",
    className: "bg-success-soft text-success",
  },
  "invitation-sent": {
    icon: "mail",
    className: "bg-primary-soft text-primary-strong",
  },
  "company-blocked": {
    icon: "lock",
    className: "bg-danger-soft text-danger",
  },
};

export function AdministrativeActions({
  actions,
}: {
  actions: readonly AdministrativeAction[];
}) {
  return (
    <Card className="h-full overflow-hidden">
      <div className="border-b border-line px-5 py-4 sm:px-6">
        <h2 className="font-bold text-ink">Últimas ações administrativas</h2>
        <p className="mt-1 text-xs text-muted">
          Eventos ilustrativos, sem registro de auditoria real
        </p>
      </div>
      <ol className="divide-y divide-line px-5 sm:px-6">
        {actions.map((action) => {
          const presentation = actionPresentation[action.kind];

          return (
            <li className="flex gap-3 py-3.5" key={action.id}>
              <span
                aria-hidden="true"
                className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-control ${presentation.className}`}
              >
                <Icon name={presentation.icon} className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <p className="text-sm font-semibold text-ink">{action.title}</p>
                  <time
                    className="shrink-0 text-xs text-muted"
                    dateTime={action.occurredAt}
                  >
                    {formatDateTimePtBr(action.occurredAt)}
                  </time>
                </div>
                <p className="mt-1 text-xs leading-5 text-muted">
                  {action.description}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
