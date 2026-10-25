export async function estoqueRequest<T>(
  filialId: string,
  recurso: string,
  query: Record<string, string> = {},
  body?: unknown,
  request: typeof fetch = fetch,
): Promise<T> {
  try {
    const result = await request(
      `/api/empresa/estoque/${recurso}?${new URLSearchParams({ ...query, filialId })}`,
      {
        method: body === undefined ? "GET" : "POST",
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
        ...(body === undefined
          ? {}
          : {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }),
      },
    );
    if (!result.ok) {
      const messages: Record<number, string> = {
        400: "Confira os campos e a seleção de local/unidades.",
        401: "Sua sessão expirou. Entre novamente.",
        403: "Operação não autorizada para esta filial.",
        404: "Produto ou local indisponível nesta filial.",
        409: "Operação recusada: confira saldo no local de origem, locais ativos, unidades e divergências de conferência.",
      };
      throw new Error(
        messages[result.status] ??
          "Não foi possível confirmar o resultado. Tente novamente com os mesmos dados.",
      );
    }
    return (await result.json()) as T;
  } catch (error) {
    if (error instanceof Error && error.name === "Error") throw error;
    throw new Error(
      "Não foi possível confirmar o resultado. Tente novamente com os mesmos dados.",
    );
  }
}
