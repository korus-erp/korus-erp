export type DashboardDia = {
  dia: string;
  produtos?: number;
  entradas?: number;
  saidas?: number;
  ajustes?: number;
};

export type DashboardMovimento = {
  id: string;
  produto: string;
  filial: string;
  tipo: 'ENTRADA' | 'SAIDA' | 'AJUSTE';
  sentido: 'AUMENTO' | 'REDUCAO';
  quantidade: number;
  ocorridoEm: string;
};

export type DashboardData = {
  periodoDias: 7 | 30;
  produtosAtivos?: number;
  produtosCriados?: number;
  movimentos?: number;
  unidadesDisponiveisLoja?: number;
  filiaisAtivas: number;
  serie?: DashboardDia[];
  recentes?: DashboardMovimento[];
};

const contador = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;
const diaValido = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

export function isDashboardData(value: unknown): value is DashboardData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  const catalogo = data.produtosAtivos !== undefined;
  const estoque = data.movimentos !== undefined;
  const permitido = (habilitado: boolean, value: unknown) =>
    habilitado ? contador(value) : value === undefined;
  return (data.periodoDias === 7 || data.periodoDias === 30) &&
    permitido(catalogo, data.produtosAtivos) && permitido(catalogo, data.produtosCriados) &&
    permitido(estoque, data.movimentos) && permitido(estoque, data.unidadesDisponiveisLoja) &&
    contador(data.filiaisAtivas) &&
    (catalogo || estoque ? Array.isArray(data.serie) && data.serie.length === data.periodoDias &&
    data.serie.every((item: unknown) => {
      if (!item || typeof item !== 'object') return false;
      const day = item as Record<string, unknown>;
      return diaValido(day.dia) && permitido(catalogo, day.produtos) &&
        permitido(estoque, day.entradas) && permitido(estoque, day.saidas) && permitido(estoque, day.ajustes);
    }) : data.serie === undefined) &&
    (estoque ? Array.isArray(data.recentes) && data.recentes.length <= 6 &&
    data.recentes.every((item: unknown) => {
      if (!item || typeof item !== 'object') return false;
      const movement = item as Record<string, unknown>;
      return typeof movement.id === 'string' &&
        typeof movement.produto === 'string' &&
        typeof movement.filial === 'string' &&
        ['ENTRADA', 'SAIDA', 'AJUSTE'].includes(String(movement.tipo)) &&
        ['AUMENTO', 'REDUCAO'].includes(String(movement.sentido)) &&
        contador(movement.quantidade) &&
        typeof movement.ocorridoEm === 'string' &&
        !Number.isNaN(Date.parse(movement.ocorridoEm));
    }) : data.recentes === undefined);
}

export function formatarDia(dia: string): string {
  const [ano, mes, data] = dia.split('-');
  return `${data}/${mes}/${ano}`;
}
