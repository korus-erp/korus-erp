import { redirect } from "next/navigation";
import type { ComponentType, ReactNode } from "react";
import { protectedView } from "../model/protected-view";
import type { Ambiente, IdentidadeAutenticada } from "../model/session";
import { getServerSession } from "../services/server-session";

export async function RouteAccess({
  ambiente,
  children,
  shell,
}: {
  ambiente: Ambiente;
  children: ReactNode;
  shell?: ComponentType<{
    children: ReactNode;
    identity: IdentidadeAutenticada;
  }>;
}) {
  const view = await protectedView(getServerSession(), ambiente, children, shell);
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
