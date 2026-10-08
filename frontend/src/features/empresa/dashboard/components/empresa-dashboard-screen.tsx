import { Card } from "@/components/ui/card";

export function EmpresaDashboardScreen() {
  return (
    <section aria-labelledby="empresa-dashboard-title" className="max-w-3xl">
      <div className="mb-6 space-y-1">
        <h1
          className="text-2xl font-bold tracking-tight text-ink sm:text-3xl"
          id="empresa-dashboard-title"
        >
          Ambiente da empresa
        </h1>
        <p className="text-sm text-muted sm:text-base">
          Estrutura inicial do ambiente empresarial do Korus.
        </p>
      </div>

      <Card className="p-5 sm:p-6">
        <h2 className="text-base font-semibold text-ink">Ambiente autenticado</h2>
        <p className="mt-2 text-sm leading-6 text-muted">
          Este espaço está preparado para receber os módulos empresariais em
          incrementos futuros.
        </p>
      </Card>
    </section>
  );
}
