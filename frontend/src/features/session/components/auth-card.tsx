import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";

interface AuthCardProps {
  children: ReactNode;
  description: string;
  title: string;
}

export function AuthCard({ children, description, title }: AuthCardProps) {
  return (
    <main className="grid min-h-dvh place-items-center bg-app-bg px-4 py-10">
      <Card className="w-full max-w-md p-6 sm:p-8">
        <div className="mb-8 flex items-center gap-3">
          <span
            aria-hidden="true"
            className="grid h-10 w-10 place-items-center rounded-control bg-ink text-sm font-black text-white shadow-logo"
          >
            K
          </span>
          <div>
            <p className="font-bold tracking-tight text-ink">Korus</p>
            <p className="text-sm text-muted">Acesso à plataforma</p>
          </div>
        </div>

        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>
          <p className="mt-2 text-sm text-muted">{description}</p>
        </div>

        {children}
      </Card>
    </main>
  );
}
