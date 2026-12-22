import { interpretarConfiguracao, type AlterarModulos } from "../model/modulos-empresa";

export class ModulosRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function configurarModulos(
  empresaId: string, alteracao?: AlterarModulos, signal?: AbortSignal,
) {
  const response = await fetch(`/api/super-admin/empresas/${encodeURIComponent(empresaId)}/modulos`, {
    ...(alteracao ? {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(alteracao),
    } : {}),
    cache: "no-store", signal,
  });
  const value: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const mensagem = value && typeof value === "object" && "message" in value &&
      typeof value.message === "string" ? value.message : "Não foi possível acessar a configuração modular.";
    throw new ModulosRequestError(response.status, mensagem);
  }
  const configuracao = interpretarConfiguracao(value, empresaId);
  if (!configuracao) throw new Error("Configuração modular inválida.");
  return configuracao;
}
