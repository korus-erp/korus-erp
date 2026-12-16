import type { Metadata } from "next";
import { UsersScreen } from "@/features/empresa/usuarios/components/users-screen";
import {
  readOperacionaisQuery,
  readSelecaoOperacional,
} from "@/features/empresa/usuarios/model/operacional";
import { isUuid } from "@/features/empresa/model/identifiers";
import { RouteAccess } from "@/features/session/components/route-access";
import { getServerSession } from "@/features/session/services/server-session";

export const metadata: Metadata = { title: "Usuários | Korus" };
export default async function UsuariosPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, raw] = await Promise.all([getServerSession(), searchParams]);
  const identity = session.status === "authenticated" ? session.identity : null;
  const params = new URLSearchParams();
  for (const key of [
    "filialId",
    "contextoFiliais",
    "pagina",
    "limite",
    "busca",
    "estado",
    "usuarioId",
    "usuarioFilialId",
  ]) {
    if (typeof raw[key] === "string") params.set(key, raw[key]);
  }
  const requestedFilial = params.get("filialId");
  const filialId =
    requestedFilial && isUuid(requestedFilial) ? requestedFilial : null;
  return (
    <RouteAccess ambiente="empresa">
      {identity?.perfil === "ADMINISTRADOR" && identity.empresaId ? (
        <UsersScreen
          empresaId={identity.empresaId}
          filialIdAtiva={filialId}
          todasFiliais={params.get("contextoFiliais") === "todas"}
          perfil="ADMINISTRADOR"
          initialQuery={readOperacionaisQuery(params)}
          initialSelection={readSelecaoOperacional(params)}
          key={`${identity.empresaId}:${filialId ?? "consolidado"}:${params.toString()}`}
        />
      ) : identity?.perfil === "OPERACIONAL" ? (
        <section role="alert">
          <h1 className="text-xl font-semibold">Acesso negado</h1>
          <p>Você não tem permissão para acessar esta área.</p>
        </section>
      ) : null}
    </RouteAccess>
  );
}
