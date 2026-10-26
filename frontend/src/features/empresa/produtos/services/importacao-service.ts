import { isUuid } from "../../model/identifiers.ts";
import {
  isResultadoImportacao,
  type ComandoImportacao,
  type ResultadoImportacao,
} from "../model/importacao.ts";
import { CatalogoRequestError } from "./catalogo-service.ts";

export function importacaoUrl(empresaId: string, filialId: string) {
  if (![empresaId, filialId].every(isUuid))
    throw new CatalogoRequestError("invalid");
  return `/api/empresa/empresas/${empresaId}/filiais/${filialId}/produtos`;
}
export async function importarCsv(
  empresaId: string,
  filialId: string,
  comando: ComandoImportacao,
  confirmar: boolean,
  request: typeof fetch = fetch,
): Promise<ResultadoImportacao> {
  let response: Response;
  try {
    response = await request(
      `${importacaoUrl(empresaId, filialId)}/importacao/${confirmar ? "confirmar" : "previa"}`,
      {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(comando),
        signal: AbortSignal.timeout(30_000),
      },
    );
  } catch {
    throw new CatalogoRequestError("unavailable");
  }
  if (response.status === 401)
    throw new CatalogoRequestError("unauthenticated");
  if (response.status === 403) throw new CatalogoRequestError("forbidden");
  if (response.status === 400 || response.status === 413)
    throw new CatalogoRequestError("invalid");
  if (response.status !== 201) throw new CatalogoRequestError("unavailable");
  const result: unknown = await response.json();
  if (!isResultadoImportacao(result))
    throw new CatalogoRequestError("unavailable");
  return result;
}

export function baixarCsv(conteudo: string, nome: string) {
  const url = URL.createObjectURL(
    new Blob([conteudo], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportarCatalogo(
  empresaId: string,
  filialId: string,
  request: typeof fetch = fetch,
) {
  const response = await request(
    `${importacaoUrl(empresaId, filialId)}/exportar`,
    {
      cache: "no-store",
      credentials: "same-origin",
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (response.status === 401)
    throw new CatalogoRequestError("unauthenticated");
  if (response.status === 403) throw new CatalogoRequestError("forbidden");
  if (
    !response.ok ||
    !response.headers.get("content-type")?.startsWith("text/csv")
  )
    throw new CatalogoRequestError("unavailable");
  baixarCsv(await response.text(), "catalogo-produtos.csv");
}
