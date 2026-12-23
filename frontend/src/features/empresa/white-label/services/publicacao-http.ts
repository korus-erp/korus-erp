import "server-only";
import { SESSION_COOKIE } from "@/features/session/services/session-cookie";
import { resolveBackendBaseUrl } from "@/features/session/services/session-service";
import { lerPublicacaoEmpresa } from "../model/publicacao";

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
    const dados = lerPublicacaoEmpresa(await resposta.json());
    return dados ? { status: 200, dados } : { status: 503, dados: null };
  } catch {
    return { status: 503, dados: null };
  }
}
