import { lerTemaPublicado } from "@/config/white-label";
import { isPropostaPublica, isResultadoDecisao, type PropostaPublica, type ResultadoDecisao, type TipoDecisao } from "../model/proposta";

export class PropostaRequestError extends Error {
  constructor(readonly kind: "indisponivel" | "conflito" | "incerto") { super(kind); }
}
const path = "/api/publico/ordens-servico/proposta";
async function requestJson(token: string, command: unknown, request: typeof fetch, signal?: AbortSignal): Promise<unknown> {
  let response: Response;
  try {
    response = await request(command ? `${path}/decisao` : path, {
      method: command ? "POST" : "GET", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
      headers: { "X-OS-Token": token, ...(command ? { "Content-Type": "application/json" } : {}) },
      ...(command ? { body: JSON.stringify(command) } : {}), signal,
    });
  } catch { throw new PropostaRequestError("incerto"); }
  if (response.status === 404 || response.status === 400 || response.status === 403) throw new PropostaRequestError("indisponivel");
  if (response.status === 409) throw new PropostaRequestError("conflito");
  if (!response.ok) throw new PropostaRequestError("incerto");
  if (response.status !== (command ? 201 : 200)) throw new PropostaRequestError("incerto");
  try { return await response.json(); } catch { throw new PropostaRequestError("incerto"); }
}
export async function consultarProposta(token: string, request: typeof fetch = fetch, signal?: AbortSignal): Promise<PropostaPublica> {
  const value = await requestJson(token, undefined, request, signal);
  if (!isPropostaPublica(value)) throw new PropostaRequestError("incerto");
  return { ...value, ...(value.temaPublicado === undefined ? {} : { temaPublicado: lerTemaPublicado(value.temaPublicado) }) };
}
export async function decidirProposta(token: string, command: { chaveIdempotencia: string; numeroVersao: number; tipo: TipoDecisao }, request: typeof fetch = fetch): Promise<ResultadoDecisao> {
  const value = await requestJson(token, command, request);
  if (!isResultadoDecisao(value) || value.numeroVersao !== command.numeroVersao
    || value.situacao !== (command.tipo === "AUTORIZADA" ? "AUTORIZADA" : "RECUSADA_AGUARDANDO_RETIRADA")) throw new PropostaRequestError("incerto");
  return value;
}

export async function consultarLogoProposta(token: string, versao: number, signal: AbortSignal) {
  const response = await fetch(`${path}/logo?versao=${versao}`, {
    credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
    headers: { "X-OS-Token": token }, signal,
  });
  const mime = response.headers.get("content-type");
  if (!response.ok || (mime !== "image/png" && mime !== "image/webp")) return null;
  return response.blob();
}
