import type { TemaWhiteLabel } from "@/config/white-label";
import type { ConfiguracaoWhiteLabel, PreviaWhiteLabel } from "../model/white-label";

const prefixo = (empresaId: string) =>
  `/api/super-admin/empresas/${encodeURIComponent(empresaId)}/white-label`;

export const imagemDaPrevia = (empresaId: string, tipo: "logo" | "favicon", revisao: number) =>
  `${prefixo(empresaId)}/preview/${tipo}?revisao=${revisao}`;

export class WhiteLabelRequestError extends Error {
  constructor(readonly status: number, readonly codigo: string | undefined, mensagem: string) {
    super(mensagem);
  }
}

async function requisitar<T>(destino: string, init?: RequestInit): Promise<T> {
  const resposta = await fetch(destino, { ...init, cache: "no-store", credentials: "same-origin" });
  const data = await resposta.json().catch(() => null);
  if (!resposta.ok || !data) {
    let mensagem = "Não foi possível concluir a operação. Tente novamente.";
    if (resposta.status === 409) mensagem = "O rascunho foi alterado. Recarregue a versão atual antes de continuar.";
    if (resposta.status === 401) mensagem = "Sua sessão expirou. Entre novamente.";
    if (resposta.status === 404) mensagem = "A empresa ou o recurso não foi encontrado.";
    if (resposta.status === 403) mensagem = data?.code === "MODULE_DISABLED"
      ? "Este módulo não está habilitado para a empresa." : "Seu perfil não permite esta operação.";
    if ([400, 413, 415].includes(resposta.status)) mensagem = data?.message ?? "Confira os dados ou o arquivo informado.";
    throw new WhiteLabelRequestError(resposta.status, data?.code, mensagem);
  }
  return data as T;
}

function json(method: "PATCH" | "POST", data: object): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
}

export const whiteLabel = {
  consultar: (id: string) => requisitar<ConfiguracaoWhiteLabel>(prefixo(id)),
  editar: (id: string, revisao: number, tema: TemaWhiteLabel) =>
    requisitar<ConfiguracaoWhiteLabel>(`${prefixo(id)}/rascunho`, json("PATCH", { ...tema, revisao })),
  previa: (id: string) => requisitar<PreviaWhiteLabel>(`${prefixo(id)}/preview`),
  publicar: (id: string, revisao: number) =>
    requisitar<ConfiguracaoWhiteLabel>(`${prefixo(id)}/publicar`, json("POST", { revisao })),
  enviar: (id: string, tipo: "logo" | "favicon", revisao: number, arquivo: File) =>
    requisitar<ConfiguracaoWhiteLabel>(`${prefixo(id)}/rascunho/${tipo}?revisao=${revisao}`, {
      method: "PUT", headers: { "Content-Type": arquivo.type }, body: arquivo,
    }),
};
