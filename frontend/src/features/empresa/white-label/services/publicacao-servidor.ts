import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { getServerSession } from "@/features/session/services/server-session";
import { isSessionToken, SESSION_COOKIE } from "@/features/session/services/session-cookie";
import { consultarPublicacao } from "./publicacao-http";
import { resolverMarcaEmpresa } from "../model/publicacao";

export const getMarcaEmpresa = cache(async () => {
  const sessao = await getServerSession();
  const empresaId = sessao.status === "authenticated" && sessao.identity.perfil !== "SUPER_ADMIN" &&
    sessao.identity.capacidades?.includes("WHITE_LABEL")
    ? sessao.identity.empresaId : null;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const dados = empresaId && isSessionToken(token) ? (await consultarPublicacao(token)).dados : null;
  return { empresaId, ...resolverMarcaEmpresa(empresaId, dados) };
});
