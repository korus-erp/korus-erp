import type { TenantAuthorizationContext } from '../authorization/authorization-context.js';

export type DiaDashboard = {
  dia: string;
  produtos?: number;
  entradas?: number;
  saidas?: number;
  ajustes?: number;
};

export type MovimentoRecenteDashboard = {
  id: string;
  produto: string;
  filial: string;
  tipo: 'ENTRADA' | 'SAIDA' | 'AJUSTE';
  sentido: 'AUMENTO' | 'REDUCAO';
  quantidade: number;
  ocorridoEm: Date;
};

export type DadosEmpresaDashboard = {
  periodoDias: number;
  produtosAtivos?: number;
  produtosCriados?: number;
  movimentos?: number;
  unidadesDisponiveisLoja?: number;
  filiaisAtivas: number;
  serie?: DiaDashboard[];
  recentes?: MovimentoRecenteDashboard[];
};

export abstract class EmpresaDashboardRepository {
  abstract consultar(
    context: TenantAuthorizationContext,
    periodoDias: number,
  ): Promise<DadosEmpresaDashboard>;
}
