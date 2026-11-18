import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { BrandPanel } from "./brand-panel";

type AuthLayoutProps = {
  children: ReactNode;
};

export function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <main className="auth-page min-h-dvh lg:grid lg:grid-cols-2">
      <BrandPanel />
      <div className="auth-mobile-brand flex lg:hidden">
        <Link href="/" aria-label="Korus, voltar à página inicial" className="inline-flex">
        <Image
          alt="Korus"
          height={500}
          priority
          src="/assets/brand/korus-extenso.svg"
          width={1500}
        />
        </Link>
      </div>
      <div className="auth-form-side flex min-h-[calc(100dvh-10rem)] flex-col px-6 pb-6 pt-10 sm:px-10 lg:min-h-dvh lg:px-12 lg:pt-12">
        <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center py-8">
          {children}
        </div>
        <p className="text-center text-xs text-[var(--auth-muted)]">
          © 2026 Korus. Todos os direitos reservados.
        </p>
      </div>
    </main>
  );
}
