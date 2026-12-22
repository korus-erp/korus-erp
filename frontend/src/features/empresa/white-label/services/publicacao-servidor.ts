import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { korusBrand } from "@/config/brand";
import { marcaParaEmpresa, urlMidiaPublicada } from "@/config/white-label";
import { getServerSession } from "@/features/session/services/server-session";
import { isSessionToken, SESSION_COOKIE } from "@/features/session/services/session-cookie";
import { consultarPublicacao } from "./publicacao-http";

export const getMarcaEmpresa = cache(async () => {
  const sessao = await getServerSession();
  const empresaId = sessao.status === "authenticated" && sessao.identity.perfil !== "SUPER_ADMIN"
    ? sessao.identity.empresaId : null;
  const padrao = { marca: korusBrand, favicon: "/assets/brand/logo-korus.svg", empresaId };
  if (!empresaId) return padrao;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!isSessionToken(token)) return padrao;
  const { dados } = await consultarPublicacao(token);
  if (!dados?.publicacao || dados.empresa !== empresaId) return padrao;
  const { empresa, publicacao } = dados;
  return {
    empresaId,
    marca: marcaParaEmpresa(empresa, publicacao),
    favicon: publicacao.temFavicon ? urlMidiaPublicada(empresa, "favicon", publicacao.versao) : padrao.favicon,
  };
});
