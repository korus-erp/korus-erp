import { Card } from "@/components/ui/card";
import {
  getRegistrationChartMaximum,
  type RegistrationWeek,
} from "../model/dashboard-data";

export function RegistrationChart({
  weeks,
}: {
  weeks: readonly RegistrationWeek[];
}) {
  const maximum = getRegistrationChartMaximum(weeks);

  return (
    <Card className="h-full min-w-0 overflow-hidden">
      <div className="border-b border-line px-5 py-4 sm:px-6">
        <h2 className="font-bold text-ink">Cadastros nos últimos 30 dias</h2>
        <p className="mt-1 text-xs text-muted">
          Distribuição semanal dos cadastros ilustrativos
        </p>
      </div>

      <figure className="p-4 sm:p-5">
        <figcaption className="sr-only">
          Gráfico de barras com os cadastros ilustrativos das últimas quatro
          semanas.
        </figcaption>
        <div className="relative h-52 sm:h-56" role="img" aria-label="Cadastros por semana">
          <div
            aria-hidden="true"
            className="absolute inset-0 flex flex-col justify-between"
          >
            {[0, 1, 2, 3].map((line) => (
              <span className="block border-t border-dashed border-line" key={line} />
            ))}
          </div>
          <div className="absolute inset-0 flex items-end justify-around gap-3 px-1 sm:gap-6 sm:px-4">
            {weeks.map((week) => {
              const height =
                week.value === 0 ? 4 : Math.max(18, (week.value / maximum) * 88);

              return (
                <div
                  className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                  key={week.label}
                >
                  <span className="mb-2 text-sm font-bold text-ink">
                    {week.value}
                  </span>
                  <div
                    aria-label={`${week.label}: ${week.value} ${week.value === 1 ? "cadastro" : "cadastros"}`}
                    className="w-full max-w-16 rounded-t-control bg-primary"
                    style={{ height: `${height}%` }}
                  />
                  <span className="mt-3 whitespace-nowrap text-[11px] font-medium text-muted sm:text-xs">
                    {week.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </figure>
    </Card>
  );
}
