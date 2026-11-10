export type DashboardDia = {
  dia: string;
  produtos: number;
  entradas: number;
  saidas: number;
  ajustes: number;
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
  produtosAtivos: number;
  produtosCriados: number;
  movimentos: number;
  unidadesDisponiveisLoja: number;
  filiaisAtivas: number;
  serie: DashboardDia[];
  recentes: DashboardMovimento[];
};

const contador = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;
const diaValido = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

export function isDashboardData(value: unknown): value is DashboardData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  return (data.periodoDias === 7 || data.periodoDias === 30) &&
    contador(data.produtosAtivos) && contador(data.produtosCriados) &&
    contador(data.movimentos) && contador(data.unidadesDisponiveisLoja) &&
    contador(data.filiaisAtivas) &&
    Array.isArray(data.serie) && data.serie.length === data.periodoDias &&
    data.serie.every((item: unknown) => {
      if (!item || typeof item !== 'object') return false;
      const day = item as Record<string, unknown>;
      return diaValido(day.dia) && contador(day.produtos) &&
        contador(day.entradas) && contador(day.saidas) && contador(day.ajustes);
    }) && Array.isArray(data.recentes) && data.recentes.length <= 6 &&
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
    });
}

export function formatarDia(dia: string): string {
  const [ano, mes, data] = dia.split('-');
  return `${data}/${mes}/${ano}`;
}
