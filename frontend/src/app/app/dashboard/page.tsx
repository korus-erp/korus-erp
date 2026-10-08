import { RouteAccess } from "@/features/session/components/route-access";

export default function AppDashboardPage() {
  return (
    <RouteAccess ambiente="empresa">
      <main className="p-8">
        <h1 className="text-xl font-semibold">Ambiente da empresa</h1>
        <p>O dashboard da empresa será disponibilizado em um próximo incremento.</p>
      </main>
    </RouteAccess>
  );
}
