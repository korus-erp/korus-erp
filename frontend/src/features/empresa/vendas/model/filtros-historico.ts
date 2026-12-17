export type Filtros = { inicio: string; fim: string; estado: string; documento: string; clienteId: string; vendedorId: string; vendedorNome: string; pagina: number };
export const filtrosIniciais: Filtros = { inicio: "", fim: "", estado: "", documento: "", clienteId: "", vendedorId: "", vendedorNome: "", pagina: 1 };

function inicioDoDiaLocal(dia: string, diaSeguinte = false) {
  const calendario = new Date(dia + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !Number.isFinite(+calendario) || calendario.toISOString().slice(0, 10) !== dia) {
    throw new RangeError("Data inválida");
  }
  if (diaSeguinte) calendario.setUTCDate(calendario.getUTCDate() + 1);
  return new Date(calendario.toISOString().slice(0, -1)).toISOString();
}

export function lerFiltrosVendas(params: URLSearchParams): Filtros {
  const query = Object.fromEntries(["inicio", "fim", "estado", "vendedorId", "vendedorNome", "clienteId", "pagina"].flatMap(k => params.getAll(k).length === 1 ? [[k, params.get(k)!]] : []));
  const pagina = Number(query.pagina ?? 1);
  return { ...filtrosIniciais, ...query, pagina: Number.isInteger(pagina) && pagina > 0 && pagina <= 100000 ? pagina : 1 };
}

export function parametrosHistorico(filtros: Filtros, clienteId: string) {
  const params = new URLSearchParams({ pagina: String(filtros.pagina) });
  for (const nome of ["inicio", "fim", "estado", "vendedorId", "vendedorNome"] as const) {
    const valor = filtros[nome].trim();
    if (valor) params.set(nome, valor);
  }
  if (clienteId) params.set("clienteId", clienteId);
  return params;
}

export function parametrosConsultaHistorico(filtros: Filtros, navegacao: URLSearchParams) {
  const params = new URLSearchParams(navegacao);
  params.delete("inicio");
  params.delete("fim");
  params.set("limite", "20");
  if (filtros.inicio) params.set("inicioEm", inicioDoDiaLocal(filtros.inicio));
  if (filtros.fim) params.set("fimAntesDe", inicioDoDiaLocal(filtros.fim, true));
  return params;
}
