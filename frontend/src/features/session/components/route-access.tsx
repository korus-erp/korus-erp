import { redirect } from "next/navigation";
import type { ComponentType, ReactNode } from "react";
import { protectedView } from "../model/protected-view";
import { Card } from "@/components/ui/card";
import { BackLink } from "@/components/ui/back-link";
import { PageTitle } from "@/components/ui/page-title";
import type { Ambiente, CodigoModulo, IdentidadeAutenticada } from "../model/session";
import { getServerSession } from "../services/server-session";

export async function RouteAccess({
  ambiente,
  children,
  shell,
  capacidade,
}: {
  ambiente: Ambiente;
  capacidade?: CodigoModulo;
  children: ReactNode;
  shell?: ComponentType<{
    children: ReactNode;
    identity: IdentidadeAutenticada;
  }>;
}) {
  const view = await protectedView(getServerSession(), ambiente, children, shell, capacidade);
  if (view.status === "login") redirect("/login");
  if (view.status === "redirect") redirect(view.destination);
  if (view.status === "unavailable") {
    return (
      <section role="alert" className="p-8">
        <h1 className="text-xl font-semibold">Serviço indisponível</h1>
        <p>Não foi possível verificar sua sessão. Tente novamente em instantes.</p>
      </section>
    );
  }
  if (view.status === "module-disabled") {
    return <Card className="space-y-4 p-5 sm:p-8">
      <PageTitle>Módulo indisponível</PageTitle>
      <p role="alert" className="text-sm text-muted">Este módulo não está habilitado para a empresa.</p>
      <BackLink href="/app/dashboard" label="Voltar para o dashboard" />
    </Card>;
  }
  if (view.status === "denied") {
    return (
      <section role="alert" className="p-8">
        <h1 className="text-xl font-semibold">Acesso negado</h1>
        <p>Seu perfil não permite acessar este ambiente.</p>
      </section>
    );
  }
  return <>{view.content}</>;
}
