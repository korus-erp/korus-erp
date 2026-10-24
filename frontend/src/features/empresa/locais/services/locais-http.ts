export async function locaisRequest<T>(filialId: string, recurso: string,
  query: Record<string, string> = {}, body?: unknown, method = "POST"): Promise<T> {
  const params = new URLSearchParams({ ...query, ...(filialId ? { filialId } : {}) });
  const result = await fetch(`/api/empresa/locais${recurso ? `/${recurso}` : ""}?${params}`, {
    method: body === undefined ? "GET" : method, cache: "no-store",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!result.ok) {
    const messages: Record<number, string> = { 400: "Confira os campos informados.",
      401: "Sua sessão expirou. Entre novamente.", 403: "Operação fora do seu acesso autorizado.",
      404: "Registro indisponível nesta filial.",
      409: "Conflito: confira código, saldo, estado dos locais e modo de controle do produto." };
    throw new Error(messages[result.status] ?? "Serviço indisponível. Tente novamente.");
  }
  return result.json() as Promise<T>;
}
