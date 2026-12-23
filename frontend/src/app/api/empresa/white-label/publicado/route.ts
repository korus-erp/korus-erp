import { consultarPublicacao } from "@/features/empresa/white-label/services/publicacao-http";
import { readSessionToken } from "@/features/session/services/session-cookie";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const token = readSessionToken(request.headers.get("cookie"));
  if (!token) return new Response(null, { status: 401, headers });
  const { status, dados } = await consultarPublicacao(token, request.signal);
  return dados ? Response.json(dados, { headers }) : new Response(null, { status, headers });
}
