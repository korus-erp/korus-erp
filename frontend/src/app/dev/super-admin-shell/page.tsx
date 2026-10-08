import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { SuperAdminShell } from "@/features/super-admin/shell/components/super-admin-shell";
import { assertDevelopmentPreview } from "@/features/super-admin/shell/model/dev-preview";

export const metadata: Metadata = {
  title: "Preview do Application Shell | Korus",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default function SuperAdminShellPreviewPage() {
  assertDevelopmentPreview(process.env.NODE_ENV, notFound);

  return (
    <SuperAdminShell>
      <div className="space-y-8">
        <header>
          <Badge tone="info">Ambiente de desenvolvimento</Badge>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink sm:text-[2rem]">
            Pré-visualização do Application Shell
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Página estática para conferir sidebar, topbar, espaçamentos e
            comportamento responsivo sem autenticação ou backend.
          </p>
        </header>

        <Card className="p-6 sm:p-8">
          <p className="text-sm font-semibold text-ink">Área de conteúdo</p>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Os links da navegação levam às rotas oficiais protegidas. Este preview
            não simula sessão, permissões nem dados administrativos.
          </p>
        </Card>
      </div>
    </SuperAdminShell>
  );
}
