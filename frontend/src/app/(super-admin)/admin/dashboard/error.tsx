"use client";

import { ErrorState } from "@/components/ui/states";

export default function DashboardError({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <ErrorState
      title="Não foi possível carregar o dashboard"
      description="Ocorreu um erro ao carregar os indicadores administrativos. Tente novamente."
      onRetry={retry}
    />
  );
}
