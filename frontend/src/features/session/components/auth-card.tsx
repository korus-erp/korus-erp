import type { ReactNode } from "react";
import { AuthLayout } from "./auth-layout";

interface AuthCardProps {
  children: ReactNode;
  description: string;
  title: string;
}

export function AuthCard({ children, description, title }: AuthCardProps) {
  return (
    <AuthLayout>
      <div className="mb-8">
        <p className="mb-4 text-xs font-bold uppercase tracking-[0.2em] text-[var(--auth-eyebrow)]">Acesso à plataforma</p>
        <h1 className="text-3xl font-semibold tracking-tight text-[var(--auth-dark)] sm:text-4xl">{title}</h1>
        <p className="mt-3 text-sm leading-6 text-[var(--auth-muted)]">{description}</p>
      </div>
      {children}
    </AuthLayout>
  );
}
