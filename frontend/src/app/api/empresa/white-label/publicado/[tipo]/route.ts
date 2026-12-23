import { versaoPublicada } from "@/config/white-label";
import { respostaMidia } from "@/lib/brand-media";
import { readSessionToken, SESSION_COOKIE } from "@/features/session/services/session-cookie";
import { basePublicacao } from "@/features/empresa/white-label/services/publicacao-http";
import { relayModuleDisabled } from "@/features/empresa/services/empresa-get-relay";

export async function GET(request: Request, { params }: { params: Promise<{ tipo: string }> }) {
  const { tipo } = await params;
  const url = new URL(request.url);
  const headers = { "Cache-Control": "private, no-store" };
  const fallback = () => tipo === "favicon"
    ? new Response(null, { status: 302, headers: { ...headers, Location: "/assets/brand/logo-korus.svg" } })
    : new Response(null, { status: 404, headers });
  if (tipo !== "logo" && tipo !== "favicon") return fallback();
  const empresa = url.searchParams.get("empresa");
  const versao = url.searchParams.get("versao");
  if (url.searchParams.size !== 2 || !empresa || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(empresa)
      || !versao || !versaoPublicada(versao)) return fallback();
  const token = readSessionToken(request.headers.get("cookie"));
  const base = basePublicacao();
  if (!token || !base) return fallback();
  try {
    const destino = new URL(`/empresa/white-label/publicado/${tipo}`, base);
    destino.search = new URLSearchParams({ empresa, versao }).toString();
    const response = await fetch(destino, {
      headers: { Cookie: `${SESSION_COOKIE}=${token}` }, cache: "no-store", redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]),
    });
    return await relayModuleDisabled(response, headers) ?? await respostaMidia(response, tipo === "favicon") ?? fallback();
  } catch {
    return fallback();
  }
}
