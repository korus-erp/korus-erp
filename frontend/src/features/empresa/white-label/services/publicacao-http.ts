import "server-only";
import { lerTemaPublicado } from "@/config/white-label";
import { isUuid } from "@/features/empresa/model/identifiers";
import { SESSION_COOKIE } from "@/features/session/services/session-cookie";
import { resolveBackendBaseUrl } from "@/features/session/services/session-service";

export function basePublicacao() {
  return resolveBackendBaseUrl(process.env.KORUS_BACKEND_URL ??
    (process.env.NODE_ENV === "production" ? undefined : "http://127.0.0.1:3333"));
}

export async function consultarPublicacao(token: string, signal?: AbortSignal) {
  const base = basePublicacao();
  if (!base) return { status: 503, dados: null };
  try {
    const timeout = AbortSignal.timeout(5_000);
    const resposta = await fetch(new URL("/empresa/white-label/publicado", base), {
      headers: { Cookie: `${SESSION_COOKIE}=${token}` }, cache: "no-store", redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!resposta.ok) return { status: resposta.status, dados: null };
    const resultado = await resposta.json();
    if (typeof resultado?.empresa !== "string" || !isUuid(resultado.empresa)) return { status: 503, dados: null };
    return { status: 200, dados: { empresa: resultado.empresa as string, publicacao: lerTemaPublicado(resultado.publicacao) } };
  } catch {
    return { status: 503, dados: null };
  }
}
